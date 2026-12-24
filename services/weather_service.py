from __future__ import annotations

import datetime
import json
import logging
import os
import threading
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger("rtiempo.weather")

# Vitoria-Gasteiz - Ariznavarra (Álava, España)
DEFAULT_LATITUDE = 42.8405
DEFAULT_LONGITUDE = -2.6850
DEFAULT_CITY = "Vitoria-Gasteiz · Ariznavarra"
DEFAULT_TIMEZONE = "Europe/Madrid"
CACHE_DURATION_SECONDS = 15 * 60
MAX_CACHED_LOCATIONS = 32
FORECAST_DAYS = 14  # Open-Meteo gratuito ofrece hasta 16 días

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FRASES_PATH = os.path.join(BASE_DIR, "data", "frases.json")

# Código WMO -> (condición canvas base, icono día, icono noche, descripción en español)
WMO_MAP: Dict[int, Tuple[str, str, str, str]] = {
    0: ("clear", "clear_day.svg", "clear_night.svg", "Despejado"),
    1: ("partly-cloudy", "clear_day.svg", "mostly_clear_night.svg", "Mayormente despejado"),
    2: ("partly-cloudy", "partly_cloudy_day.svg", "partly_cloudy_night.svg", "Parcialmente nublado"),
    3: ("cloudy", "cloudy.svg", "mostly_cloudy_night.svg", "Muy nublado"),
    45: ("fog", "haze_fog.svg", "haze_fog.svg", "Niebla"),
    48: ("fog", "icy.svg", "icy.svg", "Niebla con escarcha"),
    51: ("rain", "drizzle.svg", "drizzle.svg", "Llovizna ligera"),
    53: ("rain", "drizzle.svg", "drizzle.svg", "Llovizna moderada"),
    55: ("rain", "rain_showers.svg", "rain_showers.svg", "Llovizna intensa"),
    56: ("snow", "sleet_hail.svg", "sleet_hail.svg", "Llovizna helada"),
    57: ("snow", "mixed_rain_hail_sleet.svg", "mixed_rain_hail_sleet.svg", "Llovizna helada intensa"),
    61: ("rain", "scattered_rain_showers_day.svg", "scattered_rain_showers_night.svg", "Lluvia ligera"),
    63: ("rain", "rain_showers.svg", "rain_showers.svg", "Lluvia moderada"),
    65: ("heavy-rain", "heavy_rain.svg", "heavy_rain.svg", "Lluvia fuerte"),
    66: ("rain", "wintry_mix.svg", "wintry_mix.svg", "Lluvia helada"),
    67: ("heavy-rain", "mixed_rain_hail_sleet.svg", "mixed_rain_hail_sleet.svg", "Lluvia helada fuerte"),
    71: ("snow", "flurries.svg", "flurries.svg", "Nevada ligera"),
    73: ("snow", "scattered_snow_showers_day.svg", "scattered_snow_showers_night.svg", "Nevada moderada"),
    75: ("snow", "heavy_snow.svg", "heavy_snow.svg", "Nevada intensa"),
    77: ("snow", "flurries.svg", "flurries.svg", "Granizos de nieve"),
    80: ("rain", "scattered_rain_showers_day.svg", "scattered_rain_showers_night.svg", "Chubascos ligeros"),
    81: ("rain", "rain_showers.svg", "rain_showers.svg", "Chubascos moderados"),
    82: ("heavy-rain", "heavy_rain.svg", "heavy_rain.svg", "Chubascos fuertes"),
    85: ("snow", "scattered_snow_showers_day.svg", "scattered_snow_showers_night.svg", "Chubascos de nieve"),
    86: ("snow", "heavy_snow.svg", "heavy_snow.svg", "Chubascos fuertes de nieve"),
    95: ("thunderstorm", "thunderstorms_day.svg", "thunderstorms_night.svg", "Tormenta"),
    96: ("thunderstorm", "strong_thunderstorms.svg", "strong_thunderstorms.svg", "Tormenta con granizo"),
    99: ("thunderstorm", "strong_thunderstorms.svg", "strong_thunderstorms.svg", "Tormenta fuerte con granizo"),
}

SPANISH_DAYS_SHORT = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"]
SPANISH_DAYS_LONG = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]
SPANISH_MONTHS_SHORT = [
    "ene", "feb", "mar", "abr", "may", "jun",
    "jul", "ago", "sep", "oct", "nov", "dic",
]
WIND_DIRECTIONS = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"]


def _load_phrases() -> Dict[str, List[str]]:
    try:
        with open(FRASES_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            return {
                str(k): [str(item) for item in v if isinstance(item, str) and item.strip()]
                for k, v in data.items()
                if isinstance(v, list)
            }
    except (OSError, json.JSONDecodeError) as exc:
        logger.warning("No se pudo leer data/frases.json: %s", exc)
    return {"general": ["Echa un vistazo a las próximas horas antes de salir."]}


def _wind_direction_text(degrees: Optional[float]) -> str:
    if degrees is None:
        return "—"
    idx = int((float(degrees) + 22.5) // 45) % 8
    return WIND_DIRECTIONS[idx]


def _resolve_wmo(wmo_code: int, is_day: bool) -> Tuple[str, str, str]:
    base_cond, icon_day, icon_night, description = WMO_MAP.get(
        int(wmo_code),
        ("partly-cloudy", "partly_cloudy_day.svg", "partly_cloudy_night.svg", "Variable"),
    )
    day_suffix = "day" if is_day else "night"
    condition = f"{base_cond}-{day_suffix}"
    icon = icon_day if is_day else icon_night
    return condition, icon, description


def _resolve_mascot_state(
    wmo_code: int,
    is_day: bool,
    apparent_temp: float,
    today_pop: int,
    today_precip_sum: float,
    today_temp_min: float,
    today_temp_max: float,
    wind_speed: float,
) -> str:
    if wmo_code in (95, 96, 99):
        return "tormenta"
    if wmo_code in (56, 57, 71, 73, 75, 77, 85, 86):
        return "nieve"
    if wmo_code in (51, 53, 55, 61, 63, 65, 66, 67, 80, 81, 82) or today_pop >= 55 or today_precip_sum >= 2.0:
        return "lluvia"
    if wind_speed >= 35:
        return "viento"
    if wmo_code in (45, 48):
        return "niebla"
    if apparent_temp <= 11 or today_temp_min <= 4:
        return "frio"
    if is_day and today_temp_max >= 28:
        return "calor"
    if is_day and wmo_code in (0, 1):
        return "sol"
    if not is_day:
        return "noche"
    return "nublado"


MASCOT_IMAGE_MAP: Dict[str, str] = {
    "sol": "ranita_normal.png",
    "calor": "ranita_normal.png",
    "lluvia": "ranita_lluvia.png",
    "tormenta": "ranita_lluvia.png",
    "nieve": "ranita_frio.png",
    "frio": "ranita_frio.png",
    "viento": "ranita_viento.png",
    "niebla": "ranita_normal.png",
    "nublado": "ranita_normal.png",
    "noche": "ranita_noche.png",
}


def _select_advice(mascot_state: str, now: datetime.datetime) -> Tuple[str, List[str]]:
    phrases_map = _load_phrases()
    pool = phrases_map.get(mascot_state) or phrases_map.get("general") or ["Buen tiempo para pasear."]
    # Semilla por fecha y hora para que no cambie bruscamente al recargar
    idx = (now.timetuple().tm_yday + now.hour) % len(pool)
    return pool[idx], pool


def _safe_list_get(lst: Optional[List[Any]], index: int, default: Any = None) -> Any:
    if not lst or index < 0 or index >= len(lst):
        return default
    val = lst[index]
    return default if val is None else val


class WeatherService:
    def __init__(
        self,
        latitude: float = DEFAULT_LATITUDE,
        longitude: float = DEFAULT_LONGITUDE,
        city_name: str = DEFAULT_CITY,
        timezone: str = DEFAULT_TIMEZONE,
        forecast_days: int = FORECAST_DAYS,
    ) -> None:
        self.latitude = latitude
        self.longitude = longitude
        self.city_name = city_name
        self.timezone = timezone
        self.forecast_days = forecast_days
        self._lock = threading.Lock()
        self._cached_data: Dict[Tuple[float, float, str, str], Dict[str, Any]] = {}
        self._last_fetch: Dict[Tuple[float, float, str, str], datetime.datetime] = {}

    def get_weather(
        self,
        force_refresh: bool = False,
        *,
        latitude: Optional[float] = None,
        longitude: Optional[float] = None,
        city_name: Optional[str] = None,
        timezone: Optional[str] = None,
    ) -> Dict[str, Any]:
        if (latitude is None) != (longitude is None):
            raise ValueError("Se necesitan latitud y longitud.")

        location_latitude = self.latitude if latitude is None else float(latitude)
        location_longitude = self.longitude if longitude is None else float(longitude)
        if not -90 <= location_latitude <= 90 or not -180 <= location_longitude <= 180:
            raise ValueError("Las coordenadas están fuera de rango.")

        location_name = (city_name or self.city_name).strip()
        if not location_name or len(location_name) > 120:
            raise ValueError("El nombre de la localidad no es válido.")
        location_timezone = timezone or (
            self.timezone if latitude is None else "auto"
        )
        cache_key = (
            location_latitude,
            location_longitude,
            location_name,
            location_timezone,
        )
        now = datetime.datetime.now()
        with self._lock:
            cached_data = self._cached_data.get(cache_key)
            last_fetch = self._last_fetch.get(cache_key)
            if (
                not force_refresh
                and cached_data is not None
                and last_fetch is not None
                and (now - last_fetch).total_seconds() < CACHE_DURATION_SECONDS
            ):
                return cached_data

        try:
            fresh = self._fetch_from_open_meteo(
                now,
                latitude=location_latitude,
                longitude=location_longitude,
                city_name=location_name,
                timezone=location_timezone,
            )
            with self._lock:
                self._cached_data[cache_key] = fresh
                self._last_fetch[cache_key] = now
                while len(self._cached_data) > MAX_CACHED_LOCATIONS:
                    oldest_key = next(iter(self._cached_data))
                    self._cached_data.pop(oldest_key)
                    self._last_fetch.pop(oldest_key, None)
            return fresh
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError, ValueError) as exc:
            logger.warning("Error consultando Open-Meteo: %s", exc)
            with self._lock:
                cached_data = self._cached_data.get(cache_key)
                if cached_data is not None:
                    stale = dict(cached_data)
                    stale["is_stale"] = True
                    return stale
            return self._fallback_data(now, location_name)

    def search_locations(self, query: str) -> List[Dict[str, Any]]:
        params = {
            "name": query,
            "count": 10,
            "language": "es",
            "format": "json",
        }
        url = f"https://geocoding-api.open-meteo.com/v1/search?{urllib.parse.urlencode(params)}"
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "RTiempo/1.0 (Raspberry Pi home weather PWA)"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            raw = json.loads(resp.read().decode("utf-8"))

        locations: List[Dict[str, Any]] = []
        for item in raw.get("results") or []:
            name = str(item.get("name") or "").strip()
            try:
                latitude = float(item["latitude"])
                longitude = float(item["longitude"])
            except (KeyError, TypeError, ValueError):
                continue
            if (
                not name
                or not -90 <= latitude <= 90
                or not -180 <= longitude <= 180
            ):
                continue

            admin1 = str(item.get("admin1") or "").strip()
            country = str(item.get("country") or "").strip()
            display_parts = [name]
            if admin1 and admin1.casefold() != name.casefold():
                display_parts.append(admin1)
            if country:
                display_parts.append(country)

            locations.append({
                "id": str(item.get("id") or f"{latitude:.5f},{longitude:.5f}"),
                "name": name,
                "admin1": admin1,
                "country": country,
                "display_name": ", ".join(display_parts),
                "latitude": latitude,
                "longitude": longitude,
            })
        return locations

    def _fetch_from_open_meteo(
        self,
        now: datetime.datetime,
        *,
        latitude: Optional[float] = None,
        longitude: Optional[float] = None,
        city_name: Optional[str] = None,
        timezone: Optional[str] = None,
    ) -> Dict[str, Any]:
        params = {
            "latitude": self.latitude if latitude is None else latitude,
            "longitude": self.longitude if longitude is None else longitude,
            "current": (
                "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,"
                "precipitation,weather_code,wind_speed_10m,wind_direction_10m"
            ),
            "hourly": (
                "temperature_2m,apparent_temperature,weather_code,"
                "precipitation_probability,precipitation,is_day"
            ),
            "daily": (
                "weather_code,temperature_2m_max,temperature_2m_min,"
                "precipitation_probability_max,precipitation_sum,"
                "wind_speed_10m_max,uv_index_max,sunrise,sunset"
            ),
            "timezone": timezone or self.timezone,
            "forecast_days": self.forecast_days,
        }
        url = f"https://api.open-meteo.com/v1/forecast?{urllib.parse.urlencode(params)}"
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "RTiempo/1.0 (Raspberry Pi home weather PWA)"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            raw = json.loads(resp.read().decode("utf-8"))

        current = raw.get("current", {})
        hourly = raw.get("hourly", {})
        daily = raw.get("daily", {})

        is_day = bool(current.get("is_day", 1))
        wmo = int(current.get("weather_code", 0))
        condition, icon, description = _resolve_wmo(wmo, is_day)

        temp = round(float(current.get("temperature_2m", 0.0)), 1)
        apparent_temp = round(float(current.get("apparent_temperature", temp)), 1)
        humidity = int(round(float(current.get("relative_humidity_2m", 0))))
        wind_speed = round(float(current.get("wind_speed_10m", 0.0)), 1)
        wind_dir_deg = current.get("wind_direction_10m")
        precip_now = round(float(current.get("precipitation", 0.0)), 1)

        # Procesar previsión diaria (hasta 14 días)
        daily_items: List[Dict[str, Any]] = []
        d_times = daily.get("time", [])
        d_wmo = daily.get("weather_code", [])
        d_max = daily.get("temperature_2m_max", [])
        d_min = daily.get("temperature_2m_min", [])
        d_pop = daily.get("precipitation_probability_max", [])
        d_precip = daily.get("precipitation_sum", [])
        d_wind = daily.get("wind_speed_10m_max", [])
        d_uv = daily.get("uv_index_max", [])
        d_sunrise = daily.get("sunrise", [])
        d_sunset = daily.get("sunset", [])

        for i, date_str in enumerate(d_times):
            d_obj = datetime.date.fromisoformat(date_str)
            if i == 0:
                day_label = "Hoy"
            elif i == 1:
                day_label = "Mañana"
            else:
                day_label = SPANISH_DAYS_SHORT[d_obj.weekday()]

            day_full = SPANISH_DAYS_LONG[d_obj.weekday()]
            short_date = f"{d_obj.day} {SPANISH_MONTHS_SHORT[d_obj.month - 1]}"
            item_wmo = int(_safe_list_get(d_wmo, i, 0))
            item_cond, item_icon, item_desc = _resolve_wmo(item_wmo, True)

            sr_raw = str(_safe_list_get(d_sunrise, i, ""))
            ss_raw = str(_safe_list_get(d_sunset, i, ""))
            sr_time = sr_raw.split("T")[-1][:5] if "T" in sr_raw else "—"
            ss_time = ss_raw.split("T")[-1][:5] if "T" in ss_raw else "—"

            daily_items.append({
                "date": date_str,
                "day_label": day_label,
                "day_full": day_full,
                "short_date": short_date,
                "temp_min": round(float(_safe_list_get(d_min, i, 0.0)), 1),
                "temp_max": round(float(_safe_list_get(d_max, i, 0.0)), 1),
                "condition": item_cond,
                "icon": item_icon,
                "description": item_desc,
                "pop": int(round(float(_safe_list_get(d_pop, i, 0)))),
                "precipitation_sum": round(float(_safe_list_get(d_precip, i, 0.0)), 1),
                "wind_speed_max": round(float(_safe_list_get(d_wind, i, 0.0)), 1),
                "uv_index_max": round(float(_safe_list_get(d_uv, i, 0.0)), 1),
                "sunrise": sr_time,
                "sunset": ss_time,
            })

        today = daily_items[0] if daily_items else {
            "temp_min": temp,
            "temp_max": temp,
            "pop": 0,
            "precipitation_sum": 0.0,
            "uv_index_max": 0.0,
            "sunrise": "—",
            "sunset": "—",
        }

        # Procesar próximas 24 horas
        hourly_items: List[Dict[str, Any]] = []
        h_times = hourly.get("time", [])
        if h_times:
            current_time_str = str(current.get("time", now.strftime("%Y-%m-%dT%H:00")))
            current_hour_prefix = current_time_str[:13] + ":00"
            start_idx = 0
            for idx, t in enumerate(h_times):
                if t >= current_hour_prefix:
                    start_idx = idx
                    break

            h_temp = hourly.get("temperature_2m", [])
            h_app = hourly.get("apparent_temperature", [])
            h_wmo = hourly.get("weather_code", [])
            h_pop = hourly.get("precipitation_probability", [])
            h_precip = hourly.get("precipitation", [])
            h_is_day = hourly.get("is_day", [])

            for i in range(start_idx, min(start_idx + 24, len(h_times))):
                t_str = h_times[i]
                time_label = "Ahora" if i == start_idx else t_str.split("T")[-1][:5]
                item_is_day = bool(_safe_list_get(h_is_day, i, 1))
                item_wmo = int(_safe_list_get(h_wmo, i, 0))
                item_cond, item_icon, item_desc = _resolve_wmo(item_wmo, item_is_day)

                hourly_items.append({
                    "time": time_label,
                    "temp": round(float(_safe_list_get(h_temp, i, temp)), 1),
                    "apparent_temp": round(float(_safe_list_get(h_app, i, temp)), 1),
                    "condition": item_cond,
                    "icon": item_icon,
                    "description": item_desc,
                    "pop": int(round(float(_safe_list_get(h_pop, i, 0)))),
                    "precipitation": round(float(_safe_list_get(h_precip, i, 0.0)), 1),
                    "is_day": item_is_day,
                })

        mascot_state = _resolve_mascot_state(
            wmo_code=wmo,
            is_day=is_day,
            apparent_temp=apparent_temp,
            today_pop=today["pop"],
            today_precip_sum=today["precipitation_sum"],
            today_temp_min=today["temp_min"],
            today_temp_max=today["temp_max"],
            wind_speed=wind_speed,
        )
        advice, advice_list = _select_advice(mascot_state, now)

        if daily_items:
            week_min = min(d["temp_min"] for d in daily_items)
            week_max = max(d["temp_max"] for d in daily_items)
        else:
            week_min = today["temp_min"]
            week_max = today["temp_max"]

        return {
            "city_name": city_name or self.city_name,
            "temp": temp,
            "apparent_temp": apparent_temp,
            "temp_min": today["temp_min"],
            "temp_max": today["temp_max"],
            "humidity": humidity,
            "wind_speed": wind_speed,
            "wind_direction": _wind_direction_text(wind_dir_deg),
            "precipitation": precip_now,
            "precipitation_prob": today["pop"],
            "uv_index_max": today["uv_index_max"],
            "condition": condition,
            "description": description,
            "icon": icon,
            "is_day": is_day,
            "sunrise": today["sunrise"],
            "sunset": today["sunset"],
            "mascot_state": mascot_state,
            "mascot_image": MASCOT_IMAGE_MAP.get(mascot_state, "ranita_normal.png"),
            "advice": advice,
            "advice_list": advice_list,
            "updated_at": now.strftime("%H:%M"),
            "week_min": week_min,
            "week_max": week_max,
            "is_stale": False,
            "offline": False,
            "hourly": hourly_items,
            "daily": daily_items,
        }

    def _fallback_data(
        self,
        now: datetime.datetime,
        city_name: Optional[str] = None,
    ) -> Dict[str, Any]:
        return {
            "city_name": city_name or self.city_name,
            "temp": 0,
            "apparent_temp": 0,
            "temp_min": 0,
            "temp_max": 0,
            "humidity": 0,
            "wind_speed": 0,
            "wind_direction": "—",
            "precipitation": 0,
            "precipitation_prob": 0,
            "uv_index_max": 0,
            "condition": "cloudy-day",
            "description": "Sin conexión con el servicio meteorológico",
            "icon": "not_available.svg",
            "is_day": True,
            "sunrise": "—",
            "sunset": "—",
            "mascot_state": "nublado",
            "mascot_image": "ranita_normal.png",
            "advice": "Comprueba la conexión WiFi e inténtalo de nuevo.",
            "advice_list": ["Comprueba la conexión WiFi e inténtalo de nuevo."],
            "updated_at": now.strftime("%H:%M"),
            "week_min": 0,
            "week_max": 0,
            "is_stale": True,
            "offline": True,
            "hourly": [],
            "daily": [],
        }


weather_service = WeatherService()
