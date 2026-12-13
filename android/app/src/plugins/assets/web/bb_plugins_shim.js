(function () {
    "use strict";

    function assetUrl(path) {
        return new URL(path, window.document.baseURI).href;
    }

    window.BBPluginPath = assetUrl("plugins/").replace(/\/$/, "");
    window.BBPluginUpdatesPath = assetUrl("plugins/updates.json");

    var MARKER = "bb_preinstalled_plugins_v1";
    var STORAGE_KEY = "StateMemory.installed_plugins";
    try {
        if (window.localStorage.getItem(MARKER)) {
            return;
        }

        var request = new XMLHttpRequest();
        request.open("GET", "plugins/preinstalled.json", false);
        request.send(null);
        if (request.status < 200 || request.status >= 300) {
            throw new Error("HTTP " + request.status);
        }

        var preinstalled = JSON.parse(request.responseText);
        var installed;
        try {
            installed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]");
        } catch (error) {
            installed = [];
        }
        if (!Array.isArray(installed)) {
            installed = [];
        }

        var known = {};
        installed.forEach(function (plugin) {
            if (plugin && plugin.id) {
                known[plugin.id] = true;
            }
        });
        preinstalled.forEach(function (plugin) {
            if (!plugin || !plugin.id || known[plugin.id]) {
                return;
            }
            installed.push({
                id: plugin.id,
                version: plugin.version,
                source: "store"
            });
            known[plugin.id] = true;
        });

        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(installed));
        window.localStorage.setItem(MARKER, "1");
        console.log("Plugins precargados: " + preinstalled.length);
    } catch (error) {
        console.error("No se pudieron precargar los plugins", error);
    }
})();
