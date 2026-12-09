(function () {
    if (window.__bbAndroidBridgeReady) {
        return;
    }

    var bridge = window.AndroidBridge;
    if (!bridge) {
        return;
    }

    var blobUrls = new Map();

    function remember(url, blob) {
        try {
            blobUrls.set(url, blob);
        } catch (e) {
        }
    }

    try {
        var originalCreate = URL.createObjectURL;
        if (originalCreate) {
            URL.createObjectURL = function (blob) {
                var url = originalCreate.call(URL, blob);
                remember(url, blob);
                return url;
            };
        }
    } catch (e) {
    }

    try {
        if (window.webkitURL && window.webkitURL.createObjectURL) {
            var originalWebkitCreate = window.webkitURL.createObjectURL;
            window.webkitURL.createObjectURL = function (blob) {
                var url = originalWebkitCreate.call(window.webkitURL, blob);
                remember(url, blob);
                return url;
            };
        }
    } catch (e) {
    }

    function base64FromDataUrl(dataUrl) {
        var comma = dataUrl.indexOf(',');
        if (comma < 0) {
            return '';
        }
        var meta = dataUrl.slice(5, comma);
        var data = dataUrl.slice(comma + 1);
        if (meta.indexOf(';base64') >= 0) {
            return data;
        }
        try {
            return btoa(unescape(encodeURIComponent(decodeURIComponent(data))));
        } catch (e) {
            return '';
        }
    }

    function sendBlob(name, blob) {
        if (!blob || !bridge.saveFile) {
            return;
        }
        try {
            var reader = new FileReader();
            reader.onloadend = function () {
                try {
                    var result = String(reader.result || '');
                    var comma = result.indexOf(',');
                    var base64 = comma >= 0 ? result.slice(comma + 1) : '';
                    if (base64) {
                        bridge.saveFile(name || blob.name || 'blockbench-export', base64);
                    }
                } catch (e) {
                }
            };
            reader.readAsDataURL(blob);
        } catch (e) {
        }
    }

    function sendUrl(name, href) {
        if (!href) {
            return false;
        }
        if (href.indexOf('blob:') === 0) {
            var blob = blobUrls.get(href);
            if (blob) {
                sendBlob(name, blob);
                return true;
            }
        } else if (href.indexOf('data:') === 0) {
            var base64 = base64FromDataUrl(href);
            if (base64) {
                bridge.saveFile(name || 'blockbench-export', base64);
                return true;
            }
        } else if (href.indexOf('http') === 0) {
            try {
                fetch(href).then(function (response) {
                    return response.blob();
                }).then(function (blob) {
                    sendBlob(name, blob);
                }).catch(function () {
                });
                return true;
            } catch (e) {
            }
        }
        return false;
    }

    function interceptAnchor(anchor) {
        try {
            if (!anchor || !anchor.download) {
                return false;
            }
            var href = anchor.getAttribute('href') || anchor.href || '';
            return sendUrl(anchor.download, href);
        } catch (e) {
            return false;
        }
    }

    var originalDispatch = HTMLAnchorElement.prototype.dispatchEvent;
    HTMLAnchorElement.prototype.dispatchEvent = function (event) {
        try {
            if (event && event.type === 'click' && this.download && interceptAnchor(this)) {
                return true;
            }
        } catch (e) {
        }
        return originalDispatch.call(this, event);
    };

    var originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
        try {
            if (this.download && interceptAnchor(this)) {
                return;
            }
        } catch (e) {
        }
        return originalClick.apply(this, arguments);
    };

    document.addEventListener('click', function (event) {
        var target = event.target;
        var anchor = target && target.closest ? target.closest('a[download]') : null;
        if (anchor && interceptAnchor(anchor)) {
            event.preventDefault();
            event.stopPropagation();
        }
    }, true);

    var originalSaveAs = window.saveAs;
    if (typeof originalSaveAs === 'function') {
        window.saveAs = function (blobOrUrl, name) {
            try {
                if (blobOrUrl instanceof Blob) {
                    sendBlob(name, blobOrUrl);
                    return;
                }
                if (typeof blobOrUrl === 'string' && sendUrl(name, blobOrUrl)) {
                    return;
                }
            } catch (e) {
            }
            return originalSaveAs.apply(this, arguments);
        };
    }

    window.__bbAndroidBridgeReady = true;
})();
