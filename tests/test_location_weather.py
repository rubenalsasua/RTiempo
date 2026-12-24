import io
import json
import unittest
from unittest.mock import Mock, patch

from app import app
from services.weather_service import WeatherService


class LocationApiTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    @patch("app.weather_service.get_weather")
    def test_weather_without_location_uses_primary_vitoria(self, get_weather):
        get_weather.return_value = {"city_name": "Vitoria-Gasteiz"}

        response = self.client.get("/api/weather")

        self.assertEqual(response.status_code, 200)
        get_weather.assert_called_once_with(force_refresh=False)

    @patch("app.weather_service.get_weather")
    def test_weather_accepts_selected_location_and_auto_timezone(self, get_weather):
        get_weather.return_value = {"city_name": "Bilbao"}

        response = self.client.get(
            "/api/weather?latitude=43.263&longitude=-2.935&city=Bilbao"
        )

        self.assertEqual(response.status_code, 200)
        get_weather.assert_called_once_with(
            force_refresh=False,
            latitude=43.263,
            longitude=-2.935,
            city_name="Bilbao",
            timezone="auto",
        )

    @patch("app.weather_service.get_weather")
    def test_weather_rejects_invalid_coordinates(self, get_weather):
        response = self.client.get(
            "/api/weather?latitude=91&longitude=-2.935&city=Bilbao"
        )

        self.assertEqual(response.status_code, 400)
        get_weather.assert_not_called()

    @patch("app.weather_service.search_locations")
    def test_location_search_requires_a_query(self, search_locations):
        response = self.client.get("/api/locations/search?q=x")

        self.assertEqual(response.status_code, 400)
        search_locations.assert_not_called()


class WeatherLocationCacheTests(unittest.TestCase):
    def test_weather_cache_is_separate_for_each_location(self):
        service = WeatherService()
        fetch = Mock(side_effect=lambda _now, **kwargs: {"city_name": kwargs["city_name"]})
        with patch.object(service, "_fetch_from_open_meteo", fetch):
            vitoria = service.get_weather()
            bilbao = service.get_weather(
                latitude=43.263,
                longitude=-2.935,
                city_name="Bilbao",
                timezone="auto",
            )
            bilbao_cached = service.get_weather(
                latitude=43.263,
                longitude=-2.935,
                city_name="Bilbao",
                timezone="auto",
            )

        self.assertEqual(vitoria["city_name"], "Vitoria-Gasteiz · Ariznavarra")
        self.assertEqual(bilbao["city_name"], "Bilbao")
        self.assertIs(bilbao, bilbao_cached)
        self.assertEqual(fetch.call_count, 2)

    @patch("services.weather_service.urllib.request.urlopen")
    def test_geocoding_results_include_a_readable_location_name(self, urlopen):
        urlopen.return_value = io.BytesIO(json.dumps({
            "results": [{
                "id": 123,
                "name": "Bilbao",
                "admin1": "Bizkaia",
                "country": "España",
                "latitude": 43.263,
                "longitude": -2.935,
            }]
        }).encode("utf-8"))

        locations = WeatherService().search_locations("Bilbao")

        self.assertEqual(len(locations), 1)
        self.assertEqual(locations[0]["display_name"], "Bilbao, Bizkaia, España")
        self.assertEqual(locations[0]["latitude"], 43.263)


if __name__ == "__main__":
    unittest.main()
