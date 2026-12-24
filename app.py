import math
import os
import urllib.error

from flask import Flask, jsonify, render_template, request, send_from_directory

from services.weather_service import weather_service

app = Flask(__name__)


@app.route("/")
def index():
    initial_weather = weather_service.get_weather()
    return render_template("index.html", initial_weather=initial_weather)


@app.route("/api/weather")
def api_weather():
    return _weather_response(force_refresh=False)


@app.route("/api/weather/refresh", methods=["POST"])
def api_weather_refresh():
    return _weather_response(force_refresh=True)


def _weather_response(force_refresh):
    latitude = request.args.get("latitude")
    longitude = request.args.get("longitude")
    city_name = request.args.get("city")

    if latitude is None and longitude is None and city_name is None:
        return jsonify(weather_service.get_weather(force_refresh=force_refresh))
    if latitude is None or longitude is None or city_name is None:
        return jsonify({"error": "Indica localidad, latitud y longitud."}), 400

    try:
        latitude_value = float(latitude)
        longitude_value = float(longitude)
    except ValueError:
        return jsonify({"error": "Las coordenadas no son válidas."}), 400
    if (
        not math.isfinite(latitude_value)
        or not math.isfinite(longitude_value)
        or not -90 <= latitude_value <= 90
        or not -180 <= longitude_value <= 180
        or not city_name.strip()
        or len(city_name.strip()) > 120
    ):
        return jsonify({"error": "La localidad o las coordenadas no son válidas."}), 400

    return jsonify(weather_service.get_weather(
        force_refresh=force_refresh,
        latitude=latitude_value,
        longitude=longitude_value,
        city_name=city_name.strip(),
        timezone="auto",
    ))


@app.route("/api/locations/search")
def api_location_search():
    query = request.args.get("q", "").strip()
    if not 2 <= len(query) <= 80:
        return jsonify({"error": "Escribe entre 2 y 80 caracteres para buscar."}), 400

    try:
        locations = weather_service.search_locations(query)
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        app.logger.warning("No se pudieron buscar localidades en Open-Meteo: %s", exc)
        return jsonify({"error": "No se pudieron buscar localidades. Inténtalo de nuevo."}), 502

    return jsonify({"results": locations})


@app.route("/manifest.json")
def manifest():
    return send_from_directory(
        os.path.join(app.root_path, "static"),
        "manifest.json",
        mimetype="application/manifest+json",
    )


@app.route("/sw.js")
def service_worker():
    response = send_from_directory(
        os.path.join(app.root_path, "static"),
        "sw.js",
        mimetype="application/javascript",
    )
    response.headers["Cache-Control"] = "no-cache"
    return response


@app.route("/health")
def health():
    return jsonify({"status": "ok", "app": "RTiempo"})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    app.run(host="0.0.0.0", port=port, debug=debug)
