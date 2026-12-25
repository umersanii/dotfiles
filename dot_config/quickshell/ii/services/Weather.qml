pragma Singleton
pragma ComponentBehavior: Bound

import Quickshell
import Quickshell.Io
import QtQuick
import QtPositioning

import qs.modules.common

Singleton {
    id: root
    // 10 minute
    readonly property int fetchInterval: Config.options.bar.weather.fetchInterval * 60 * 1000
    readonly property string city: Config.options.bar.weather.city
    readonly property bool useUSCS: Config.options.bar.weather.useUSCS
    property bool gpsActive: Config.options.bar.weather.enableGPS

    onUseUSCSChanged: {
        root.getData();
    }
    onCityChanged: {
        root.getData();
    }

    property var location: ({
        valid: false,
        lat: 0,
        lon: 0
    })

    property var data: ({
        uv: 0,
        humidity: 0,
        sunrise: 0,
        sunset: 0,
        windDir: 0,
        wCode: 0,
        city: 0,
        wind: 0,
        precip: 0,
        visib: 0,
        press: 0,
        temp: 0,
        tempFeelsLike: 0,
        lastRefresh: 0,
        isDay: true,
    })

    readonly property var cityCoordinates: ({
        "islamabad": { lat: 33.6844, lon: 73.0479 },
        "karachi": { lat: 24.8607, lon: 67.0011 },
        "lahore": { lat: 31.5204, lon: 74.3587 },
        "rawalpindi": { lat: 33.5731, lon: 73.1898 },
        "faisalabad": { lat: 31.4181, lon: 72.9881 },
        "multan": { lat: 30.1575, lon: 71.4388 },
        "hyderabad": { lat: 25.3928, lon: 68.3829 },
        "peshawar": { lat: 34.0223, lon: 71.5789 },
        "quetta": { lat: 30.1798, lon: 66.9750 },
        "gilgit": { lat: 35.9206, lon: 74.3114 },
        "srinagar": { lat: 34.0841, lon: 75.5999 },
        "new york": { lat: 40.7128, lon: -74.0060 },
        "london": { lat: 51.5074, lon: -0.1278 },
        "paris": { lat: 48.8566, lon: 2.3522 },
        "tokyo": { lat: 35.6762, lon: 139.6503 },
        "sydney": { lat: -33.8688, lon: 151.2093 },
        "dubai": { lat: 25.2048, lon: 55.2708 },
        "singapore": { lat: 1.3521, lon: 103.8198 }
    })

    function getCityCoordinates(cityName) {
        const key = cityName.toLowerCase().trim();
        if (root.cityCoordinates.hasOwnProperty(key)) {
            return root.cityCoordinates[key];
        }
        // Default to Islamabad if city not found
        return root.cityCoordinates["islamabad"];
    }

    // --- Airport reports (METAR): measured on the spot, so they win over the forecast ---
    // Newest report of the nearest airport within 50 km, at most 100 minutes old
    function nearestReport(reports, lat, lon, now) {
        let best = null;
        for (const r of reports ?? []) {
            if (typeof r.temp !== "number" || !(now / 1000 - r.obsTime < 6000)) continue;
            const km = Math.hypot((r.lat - lat) * 111.2, (r.lon - lon) * 111.2 * Math.cos(lat * Math.PI / 180));
            if (km > 50) continue;
            if (!best || km < best.km - 0.1 || (r.icaoId === best.report.icaoId && r.obsTime > best.report.obsTime)) best = { km: km, report: r };
        }
        return best?.report ?? null;
    }
    // The report in the terms of the forecast: WMO code, km/h, km, %
    function readReport(r) {
        const groups = (r.wxString ?? "").split(/\s+/).filter(g => g && !g.startsWith("VC")); // VC: only in the vicinity
        const falling = groups.find(g => /DZ|RA|SN|SG|PL|GR|GS|UP/.test(g)) ?? "";
        const has = re => re.test(falling);
        const level = falling[0] === "-" ? 0 : falling[0] === "+" ? 2 : 1;
        const thunder = groups.some(g => /TS/.test(g));
        const foggy = groups.some(g => /FG/.test(g) && !/MI|BC|PR/.test(g)); // not shallow, patches or partial
        const covers = (r.clouds ?? []).map(c => ({ FEW: 20, SCT: 45, BKN: 75, OVC: 100, OVX: 100, VV: 100 })[c.cover] ?? 0);
        const cover = covers.length > 0 ? Math.max(...covers) : 0;
        const code = thunder ? (has(/GR|GS/) ? (level === 2 ? 99 : 96) : 95)
                   : has(/GR|GS/) ? 96
                   : has(/SN/) ? (has(/SH/) ? [85, 85, 86] : [71, 73, 75])[level]
                   : has(/SG|PL/) ? 77
                   : has(/FZ/) ? (has(/RA/) ? [66, 67, 67] : [56, 57, 57])[level]
                   : has(/RA|UP/) ? (has(/SH/) ? [80, 81, 82] : [61, 63, 65])[level]
                   : has(/DZ/) ? [51, 53, 55][level]
                   : foggy ? (r.temp <= 0 ? 48 : 45)
                   : cover < 15 ? 0 : cover < 40 ? 1 : cover < 90 ? 2 : 3;
        const wind = (r.wspd ?? 0) * 1.852;
        const miles = parseFloat(r.visib); // "6+" means more than that
        // Magnus formula: vapour pressure in hPa
        const vapour = t => 6.112 * Math.exp(17.62 * t / (243.12 + t));
        const dew = typeof r.dewp === "number" ? r.dewp : null;
        return {
            code: code,
            wet: falling !== "",
            wind: wind,
            gusts: r.wgst ? r.wgst * 1.852 : wind * 1.3, // only reported when they stand out
            windDegrees: typeof r.wdir === "number" && wind > 0 ? r.wdir : null, // null: calm or variable
            cloudCover: cover,
            temp: r.temp,
            humidity: dew === null ? null : Math.min(100, 100 * vapour(dew) / vapour(r.temp)),
            feels: dew === null ? null : r.temp + 0.33 * vapour(dew) - 0.7 * wind / 3.6 - 4, // Steadman
            visibility: isNaN(miles) || /\+/.test(r.visib) ? 10 : Math.min(10, miles * 1.609),
            pressure: r.altim ?? null,
            haze: groups.some(g => /HZ|FU|BR|DU|SA|VA|SS|DS/.test(g)) && falling === "" && !foggy
        };
    }
    function compass(degrees) {
        return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(degrees / 45) % 8];
    }

    function refineData(data, reports) {
        let temp = {};
        // Handle both wttr.in and Open-Meteo formats
        if (data?.current) {
            // Check if it's wttr.in format (has uvIndex) or Open-Meteo format (has temperature)
            if (typeof data.current.temperature !== 'undefined') {
                // Open-Meteo format
                const current = data.current;
                const daily = data?.daily;
                
                temp.city = root.city || "Location";
                const report = root.nearestReport(reports, data.latitude, data.longitude, Date.now());
                const seen = report ? root.readReport(report) : null;
                const wind = seen?.wind ?? current.windspeed ?? 0;
                const degrees = seen ? seen.windDegrees : current.wind_direction_10m;
                const celsius = seen?.temp ?? current.temperature;
                const feels = seen?.feels ?? current.apparent_temperature ?? celsius;
                const humidity = seen?.humidity ?? current.relative_humidity_2m;
                const rain = seen && !seen.wet ? 0 : current.precipitation; // the amount is only forecast
                const visibility = seen?.visibility ?? (current.visibility ?? 0) / 1000;
                const pressure = seen?.pressure ?? current.pressure_msl;

                temp.source = seen ? `${report.icaoId} ${Qt.formatTime(new Date(report.obsTime * 1000), "hh:mm")}` : "";
                temp.wCode = seen?.haze ? 45 : seen?.code ?? current.weather_code ?? 0;
                temp.isDay = current.is_day !== 0;
                temp.windDir = typeof degrees === "number" ? root.compass(degrees) : "–";
                temp.humidity = typeof humidity === "number" ? Math.round(humidity) + "%" : "--";
                
                // Extract sunrise/sunset times (format: "2026-02-16T06:51" -> "06:51")
                if (daily?.sunrise?.[0]) {
                    const sunriseStr = daily.sunrise[0];
                    temp.sunrise = sunriseStr.substring(11, 16);
                } else {
                    temp.sunrise = "--:--";
                }
                if (daily?.sunset?.[0]) {
                    const sunsetStr = daily.sunset[0];
                    temp.sunset = sunsetStr.substring(11, 16);
                } else {
                    temp.sunset = "--:--";
                }
                
                if (root.useUSCS) {
                    temp.temp = Math.round(celsius * 9/5 + 32) + "°F";
                    temp.tempFeelsLike = Math.round(feels * 9/5 + 32) + "°F";
                    temp.wind = Math.round(wind * 0.621371) + " mph";
                    temp.precip = typeof rain === "number" ? +(rain / 25.4).toFixed(2) + " in" : "--";
                    temp.visib = +(visibility * 0.621371).toFixed(1) + " mi";
                } else {
                    temp.temp = Math.round(celsius) + "°C";
                    temp.tempFeelsLike = Math.round(feels) + "°C";
                    temp.wind = Math.round(wind) + " km/h";
                    temp.precip = typeof rain === "number" ? +rain.toFixed(1) + " mm" : "--";
                    temp.visib = +visibility.toFixed(1) + " km";
                }
                temp.uv = typeof current.uv_index === "number" ? Math.round(current.uv_index) : "--";
                temp.press = typeof pressure === "number" ? Math.round(pressure) + " hPa" : "--";
                // Raw metric values for the animated wallpaper
                temp.scene = {
                    code: seen?.code ?? current.weather_code ?? 0,
                    wind: wind,
                    gusts: seen?.gusts ?? current.wind_gusts_10m ?? 0,
                    cloudCover: seen?.cloudCover ?? current.cloud_cover ?? -1,
                    temp: celsius ?? 15,
                    snowDepth: current.snow_depth ?? 0,
                    haze: seen?.haze ? seen.visibility : -1, // how far one can see through it, in km
                    dry: seen ? !seen.wet : false // thunder without rain
                };
            } else {
                // wttr.in format
                temp.uv = data?.current?.uvIndex || 0;
                temp.humidity = (data?.current?.humidity || 0) + "%";
                temp.sunrise = data?.astronomy?.sunrise || "0.0";
                temp.sunset = data?.astronomy?.sunset || "0.0";
                temp.windDir = data?.current?.winddir16Point || "N";
                temp.wCode = data?.current?.weatherCode || "113";
                temp.city = data?.location?.areaName[0]?.value || "City";
                temp.temp = "";
                temp.tempFeelsLike = "";
                if (root.useUSCS) {
                    temp.wind = (data?.current?.windspeedMiles || 0) + " mph";
                    temp.precip = (data?.current?.precipInches || 0) + " in";
                    temp.visib = (data?.current?.visibilityMiles || 0) + " m";
                    temp.press = (data?.current?.pressureInches || 0) + " psi";
                    temp.temp += (data?.current?.temp_F || 0);
                    temp.tempFeelsLike += (data?.current?.FeelsLikeF || 0);
                    temp.temp += "°F";
                    temp.tempFeelsLike += "°F";
                } else {
                    temp.wind = (data?.current?.windspeedKmph || 0) + " km/h";
                    temp.precip = (data?.current?.precipMM || 0) + " mm";
                    temp.visib = (data?.current?.visibility || 0) + " km";
                    temp.press = (data?.current?.pressure || 0) + " hPa";
                    temp.temp += (data?.current?.temp_C || 0);
                    temp.tempFeelsLike += (data?.current?.FeelsLikeC || 0);
                    temp.temp += "°C";
                    temp.tempFeelsLike += "°C";
                }
            }
        }
        
        temp.lastRefresh = DateTime.time + " • " + DateTime.date;
        root.data = temp;
    }

    function getData() {
        let lat, lon;
        
        if (root.gpsActive && root.location.valid) {
            lat = root.location.lat;
            lon = root.location.long;
        } else {
            const coords = getCityCoordinates(root.city);
            lat = coords.lat;
            lon = coords.lon;
        }
        
        // Forecast from Open-Meteo, reports of the airports around from aviationweather.gov.
        // Neither needs a key; if the reports are missing, the forecast stands alone.
        const box = [lat - 0.5, lon - 0.6, lat + 0.5, lon + 0.6].map(x => x.toFixed(1)).join(",");
        const command = `jq -nc --slurpfile f <(curl -sf --retry 1 --max-time 8 "https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature,apparent_temperature,relative_humidity_2m,weather_code,windspeed,wind_direction_10m,wind_gusts_10m,is_day,cloud_cover,precipitation,visibility,pressure_msl,uv_index,snow_depth&daily=sunrise,sunset&temperature_unit=celsius&timezone=auto" | jq -c . 2>/dev/null) --slurpfile r <(curl -sf --retry 1 --max-time 8 "https://aviationweather.gov/api/data/metar?bbox=${box}&format=json&hours=2" | jq -c . 2>/dev/null) 'if $f[0] then $f[0] + {reports: ($r[0] // [])} else empty end'`;
        
        fetcher.command[2] = command;
        fetcher.running = true;
        console.info(`[WeatherService] Fetching weather for lat=${lat}, lon=${lon}`);
    }

    Component.onCompleted: {
        if (!root.gpsActive) return;
        console.info("[WeatherService] Starting the GPS service.");
        positionSource.start();
    }

    Process {
        id: fetcher
        command: ["bash", "-c", ""]
        stdout: StdioCollector {
            onStreamFinished: {
                if (text.length === 0) {
                    console.warn("[WeatherService] Empty response from weather API");
                    return;
                }
                try {
                    const parsedData = JSON.parse(text);
                    root.refineData(parsedData, parsedData.reports);
                    console.info(`[WeatherService] Weather data updated for ${root.city}, measured at: ${root.data.source || "nowhere near, forecast only"}`);
                } catch (e) {
                    console.error(`[WeatherService] JSON parse error: ${e.message}`);
                    console.error(`[WeatherService] Response: ${text.substring(0, 200)}`);
                }
            }
        }
    }

    PositionSource {
        id: positionSource
        updateInterval: root.fetchInterval

        onPositionChanged: {
            // update the location if the given location is valid
            // if it fails getting the location, use the last valid location
            if (position.latitudeValid && position.longitudeValid) {
                root.location.lat = position.coordinate.latitude;
                root.location.long = position.coordinate.longitude;
                root.location.valid = true;
                // console.info(`📍 Location: ${position.coordinate.latitude}, ${position.coordinate.longitude}`);
                root.getData();
                // if can't get initialized with valid location deactivate the GPS
            } else {
                root.gpsActive = root.location.valid ? true : false;
                console.error("[WeatherService] Failed to get the GPS location.");
            }
        }

        onValidityChanged: {
            if (!positionSource.valid) {
                positionSource.stop();
                root.location.valid = false;
                root.gpsActive = false;
                Quickshell.execDetached(["notify-send", Translation.tr("Weather Service"), Translation.tr("Cannot find a GPS service. Using the fallback method instead."), "-a", "Shell"]);
                console.error("[WeatherService] Could not aquire a valid backend plugin.");
            }
        }
    }

    Timer {
        running: !root.gpsActive
        repeat: true
        interval: root.fetchInterval
        triggeredOnStart: !root.gpsActive
        onTriggered: root.getData()
    }
}
