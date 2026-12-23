import os

from flask import Flask, jsonify, render_template, send_from_directory

from services.weather_service import weather_service

app = Flask(__name__)


@app.route("/")
def index():
    initial_weather = weather_service.get_weather()
    return render_template("index.html", initial_weather=initial_weather)


@app.route("/api/weather")
def api_weather():
    return jsonify(weather_service.get_weather())


@app.route("/api/weather/refresh", methods=["POST"])
def api_weather_refresh():
    return jsonify(weather_service.get_weather(force_refresh=True))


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
