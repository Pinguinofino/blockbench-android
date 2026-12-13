#!/usr/bin/env python3
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB = ROOT / "android" / "app" / "src" / "main" / "assets" / "web"
BUNDLE = WEB / "dist" / "bundle.js"
INDEX = WEB / "index.html"
TRANSLATIONS = ROOT / "tools" / "es_latam.json"

SERVICE_WORKER_OLD = (
    '{async function i(){if("serviceWorker"in navigator)try{'
    'await navigator.serviceWorker.register("./service_worker.js")'
    '}catch(e){console.log(e)}}i()}'
)
SERVICE_WORKER_NEW = (
    '{async function i(){if("serviceWorker"in navigator){'
    'for(let r of await navigator.serviceWorker.getRegistrations())'
    'try{await r.unregister()}catch(e){}'
    'console.log("Service worker disabled in Android build")}}i()}'
)

INSTALLABLE_OLD = (
    'let e=this.variant==="both"||this.variant!=="desktop"&&this.variant==="web";'
)
INSTALLABLE_NEW = "let e=!0;"

LOADER_OLD = ",a=void 0;t(a,a)"
LOADER_NEW = ",a=window.BBNodeRequire||void 0;t(a,a)"

IS_APP_OLD = "var eae={LastVersion:Lm,Blockbench:he,isApp:!1};"
IS_APP_NEW = "var eae={LastVersion:Lm,Blockbench:he,isApp:!0};he.isApp=!0;"

PLUGIN_PATH_OLD = (
    'api_path:ia.cdn_mirror.value?"https://blckbn.ch/cdn/plugins":'
    '"https://cdn.jsdelivr.net/gh/JannisX11/blockbench-plugins/plugins",'
)
PLUGIN_PATH_NEW = (
    'api_path:window.BBPluginPath||(ia.cdn_mirror.value?'
    '"https://blckbn.ch/cdn/plugins":'
    '"https://cdn.jsdelivr.net/gh/JannisX11/blockbench-plugins/plugins"),'
)

PLUGIN_UPDATES_OLD = (
    'url:"https://cdn.jsdelivr.net/gh/JannisX11/blockbench-plugins/updates.json"'
)
PLUGIN_UPDATES_NEW = (
    'url:window.BBPluginUpdatesPath||'
    '"https://cdn.jsdelivr.net/gh/JannisX11/blockbench-plugins/updates.json"'
)

PLUGIN_CACHE_OLD = "K4=async function(e){let t=await St.source_cache.get(this.id);"
PLUGIN_CACHE_NEW = (
    "K4=async function(e){let t=window.BBPluginPath?void 0:"
    "await St.source_cache.get(this.id);"
)

LANG_OLD = 'ng||(ng=navigator.language.replace(/-\\w+/,""));'
LANG_NEW = 'ng||(ng="es");'

LABEL_OLD = 'es:"Espa\\xF1ol - Spanish"'
LABEL_NEW = 'es:"Espa\\xF1ol (Latinoam\\xE9rica)"'

INDEX_TRANSLATIONS = (
    (
        "An error occurred while loading Blockbench",
        "Se produjo un error al cargar Blockbench",
    ),
    (">Reload<", ">Recargar<"),
    (">Factory Reset<", ">Restablecer<"),
    (">Quit<", ">Salir<"),
    (
        (
            "Are you sure you want to reset Blockbench to factory settings? "
            "This will delete all custom settings, keybindings and installed plugins."
        ),
        (
            "¿Seguro que quieres restablecer Blockbench a la configuración de fábrica? "
            "Se eliminarán todos los ajustes, atajos de teclado y plugins instalados."
        ),
    ),
    ("Cleared Local Storage", "Almacenamiento local borrado"),
)


def replace_once(text, old, new, label):
    if old not in text:
        if new in text:
            return text, False
        raise SystemExit(f"missing anchor for {label}")
    if text.count(old) != 1:
        raise SystemExit(f"ambiguous anchor for {label}: {text.count(old)} matches")
    return text.replace(old, new, 1), True


def main():
    translations = json.loads(TRANSLATIONS.read_text(encoding="utf-8"))
    text = BUNDLE.read_text(encoding="utf-8", errors="surrogateescape")
    changed = []

    start = text.find("var NL={")
    end = text.find(";var HL=", start)
    if start < 0 or end < 0:
        raise SystemExit("could not locate the Spanish translation object")

    payload = json.dumps(translations, ensure_ascii=True, separators=(",", ":"))
    replacement = "var NL=" + payload
    current = text[start:end]
    if current != replacement:
        text = text[:start] + replacement + text[end:]
        changed.append("spanish-translations")

    text, did = replace_once(text, LABEL_OLD, LABEL_NEW, "spanish label")
    if did:
        changed.append("spanish-label")

    text, did = replace_once(text, LANG_OLD, LANG_NEW, "default language")
    if did:
        changed.append("default-language")

    text, did = replace_once(text, SERVICE_WORKER_OLD, SERVICE_WORKER_NEW, "service worker")
    if did:
        changed.append("service-worker")

    text, did = replace_once(text, INSTALLABLE_OLD, INSTALLABLE_NEW, "plugin install gate")
    if did:
        changed.append("plugin-install-gate")

    text, did = replace_once(text, LOADER_OLD, LOADER_NEW, "plugin loader")
    if did:
        changed.append("plugin-loader")

    text, did = replace_once(text, PLUGIN_PATH_OLD, PLUGIN_PATH_NEW, "plugin path")
    if did:
        changed.append("plugin-path")

    text, did = replace_once(
        text, PLUGIN_UPDATES_OLD, PLUGIN_UPDATES_NEW, "plugin updates path"
    )
    if did:
        changed.append("plugin-updates-path")

    text, did = replace_once(
        text, PLUGIN_CACHE_OLD, PLUGIN_CACHE_NEW, "local plugin cache bypass"
    )
    if did:
        changed.append("local-plugin-cache-bypass")

    app_anchor = "var eae={LastVersion:Lm,Blockbench:he,isApp:!0};"
    if "he.isApp=!0;" not in text:
        if IS_APP_OLD in text:
            text = text.replace(IS_APP_OLD, IS_APP_NEW, 1)
            changed.append("is-app")
        elif app_anchor in text:
            text = text.replace(app_anchor, IS_APP_NEW, 1)
            changed.append("is-app")
        else:
            raise SystemExit("missing anchor for isApp flag")

    if changed:
        BUNDLE.write_text(text, encoding="utf-8", errors="surrogateescape")

    with open(INDEX, "r", encoding="utf-8", newline="") as handle:
        index = handle.read()
    for old, new in INDEX_TRANSLATIONS:
        if old in index:
            index = index.replace(old, new, 1)
            changed.append("index-text")
    if '<html lang="en">' in index:
        index = index.replace('<html lang="en">', '<html lang="es">', 1)
        changed.append("index-lang")
    newline = "\r\n" if "\r\n" in index else "\n"
    node_tag = '<script src="bb_node_shim.js"></script>'
    plugins_tag = f'{newline}\t<script src="bb_plugins_shim.js"></script>'
    converter_tag = f'{newline}\t<script src="bb_converter_shim.js"></script>'
    tools_tag = (
        f"<!-- bb-tools -->{newline}\t{node_tag}{plugins_tag}{converter_tag}{newline}\t"
    )
    bundle_tag = '<script type="module" src="dist/bundle.js"></script>'
    if "bb_node_shim.js" not in index:
        if bundle_tag not in index:
            raise SystemExit("missing bundle script tag in index.html")
        index = index.replace(bundle_tag, tools_tag + bundle_tag, 1)
        changed.append("index-shim")
    else:
        if "bb_converter_shim.js" not in index:
            index = index.replace(node_tag, node_tag + converter_tag, 1)
            changed.append("index-converter-shim")
        if "bb_plugins_shim.js" not in index:
            if converter_tag in index:
                index = index.replace(
                    converter_tag, converter_tag + plugins_tag, 1
                )
            else:
                index = index.replace(node_tag, node_tag + plugins_tag, 1)
            changed.append("index-plugins-shim")
    index_changed = {
        "index-lang",
        "index-shim",
        "index-converter-shim",
        "index-plugins-shim",
        "index-text",
    }.intersection(changed)
    if index_changed:
        with open(INDEX, "w", encoding="utf-8", newline="") as handle:
            handle.write(index)

    if changed:
        print("patched:", ", ".join(changed))
    else:
        print("already patched")


if __name__ == "__main__":
    sys.exit(main())
