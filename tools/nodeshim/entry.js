(function () {
    if (window.__bbNodeShimReady) {
        return;
    }

    window.global = window;
    window.globalThis = window.globalThis || window;
    window.process = {
        env: {},
        versions: {},
        platform: "linux",
        browser: true,
        nextTick: function (fn) {
            var args = Array.prototype.slice.call(arguments, 1);
            queueMicrotask(function () {
                fn.apply(null, args);
            });
        }
    };

    var path = require("path-browserify");
    var Buffer = require("buffer").Buffer;
    var EventEmitter = require("events");
    var pako = require("pako");
    var sha1 = require("js-sha1");
    var sha256 = require("js-sha256");
    var nodeUtil = require("util");
    var nodeAssert = require("assert");

    path.posix = path;
    path.win32 = path;
    path.sep = "/";
    path.delimiter = ":";
    path.toNamespacedPath = function (p) {
        return p;
    };

    window.Buffer = Buffer;
    window.EventEmitter = EventEmitter;
    window.PathModule = path;

    var ROOT = "/blockbench";
    var currentCwd = ROOT;
    var bridge = window.AndroidBridge || null;

    function callBridge(name) {
        var fn = bridge && bridge[name];
        if (typeof fn !== "function") {
            throw new Error("Android storage bridge is not available: " + name);
        }
        return fn.apply(bridge, Array.prototype.slice.call(arguments, 1));
    }

    function toPathString(value) {
        if (value && typeof value === "object" && typeof value.toString === "function" && !(value instanceof Buffer)) {
            return value.toString();
        }
        return String(value);
    }

    function normalizePath(value) {
        var p = toPathString(value);
        if (p.indexOf("content://") === 0) {
            return p;
        }
        if (p.indexOf("file://") === 0) {
            try {
                p = new URL(p).pathname;
                p = decodeURIComponent(p);
            } catch (e) {
                p = p.slice(7);
            }
        }
        p = p.replace(/\\/g, "/");
        if (/^[A-Za-z]:\//.test(p)) {
            p = "/" + p.charAt(0) + "/" + p.slice(3);
        }
        if (p === "") {
            p = currentCwd;
        } else if (p.charAt(0) !== "/") {
            p = path.posix.join(currentCwd, p);
        }
        p = path.posix.normalize(p);
        if (p === "/" || p === ".") {
            p = currentCwd;
        }
        if (p !== ROOT && p.indexOf(ROOT + "/") !== 0 && p.indexOf("/blockbench") !== 0) {
            p = ROOT + (p.charAt(0) === "/" ? p : "/" + p);
        }
        return path.posix.normalize(p);
    }

    function fsError(code, syscall, p, dest) {
        var err = new Error(code + ": " + syscall + " '" + p + "'");
        err.code = code;
        err.errno = code === "ENOENT" ? -2 : -5;
        err.syscall = syscall;
        err.path = p;
        if (dest !== undefined) {
            err.dest = dest;
        }
        return err;
    }

    function isBuffer(value) {
        return Buffer.isBuffer(value) || value instanceof Uint8Array || value instanceof ArrayBuffer;
    }

    function toBuffer(data, encoding) {
        if (Buffer.isBuffer(data)) {
            return data;
        }
        if (typeof data === "string") {
            return Buffer.from(data, encoding || "utf8");
        }
        if (data instanceof ArrayBuffer) {
            return Buffer.from(new Uint8Array(data));
        }
        if (data && ArrayBuffer.isView(data)) {
            return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
        }
        if (data === null || data === undefined) {
            throw new TypeError("The data argument must be a string, Buffer, TypedArray or DataView");
        }
        return Buffer.from(String(data));
    }

    function decodeBase64(value) {
        return Buffer.from(value || "", "base64");
    }

    function encodeBase64(value) {
        return Buffer.from(value).toString("base64");
    }

    function nodeEncoding(value) {
        if (typeof value === "string") {
            return value;
        }
        if (value && typeof value === "object" && value.encoding) {
            return value.encoding;
        }
        return null;
    }

    function nodeFlag(value) {
        if (typeof value === "string") {
            return value;
        }
        if (value && typeof value === "object" && value.flag) {
            return value.flag;
        }
        return "w";
    }

    function isAppendFlag(flag) {
        return typeof flag === "string" && flag.indexOf("a") >= 0;
    }

    function readFileSync(file, options) {
        var p = normalizePath(file);
        var res = callBridge("fsRead", p);
        if (res === null || res === undefined) {
            throw fsError("ENOENT", "open", p);
        }
        var buffer = decodeBase64(res);
        var encoding = nodeEncoding(options);
        return encoding ? buffer.toString(encoding) : buffer;
    }

    function writeFileSync(file, data, options) {
        var p = normalizePath(file);
        var flag = nodeFlag(options);
        var encoding = nodeEncoding(options);
        var buffer = toBuffer(data, encoding);
        var append = isAppendFlag(flag);
        var ok = callBridge("fsWrite", p, encodeBase64(buffer), append);
        if (ok === false) {
            throw fsError("EIO", "open", p);
        }
    }

    function appendFileSync(file, data, options) {
        writeFileSync(file, data, options && typeof options === "object"
            ? Object.assign({}, options, {flag: "a"})
            : {flag: "a", encoding: options});
    }

    function existsSync(file) {
        try {
            return !!callBridge("fsExists", normalizePath(file));
        } catch (e) {
            return false;
        }
    }

    function mkdirSync(dir, options) {
        var p = normalizePath(dir);
        var recursive = !!(options && typeof options === "object" && options.recursive);
        if (options === true) {
            recursive = true;
        }
        if (!recursive && existsSync(p)) {
            throw fsError("EEXIST", "mkdir", p);
        }
        var ok = callBridge("fsMkdir", p, recursive);
        if (!ok && !recursive) {
            throw fsError("EACCES", "mkdir", p);
        }
        return undefined;
    }

    function Dirent(name, dir) {
        this.name = name;
        this.parentPath = "";
        this.path = "";
        this._dir = !!dir;
    }
    Dirent.prototype.isDirectory = function () {
        return this._dir;
    };
    Dirent.prototype.isFile = function () {
        return !this._dir;
    };
    Dirent.prototype.isBlockDevice = function () {
        return false;
    };
    Dirent.prototype.isCharacterDevice = function () {
        return false;
    };
    Dirent.prototype.isSymbolicLink = function () {
        return false;
    };
    Dirent.prototype.isFIFO = function () {
        return false;
    };
    Dirent.prototype.isSocket = function () {
        return false;
    };

    function readdirSync(dir, options) {
        var p = normalizePath(dir);
        var raw = callBridge("fsList", p);
        if (raw === null || raw === undefined) {
            throw fsError("ENOENT", "scandir", p);
        }
        var entries;
        try {
            entries = JSON.parse(raw);
        } catch (e) {
            entries = [];
        }
        var withFileTypes = !!(options && typeof options === "object" && options.withFileTypes);
        if (options === true) {
            withFileTypes = false;
        }
        return entries.map(function (entry) {
            var name = entry && entry.name !== undefined ? String(entry.name) : String(entry);
            var isDir = !!(entry && entry.dir);
            if (withFileTypes) {
                var dirent = new Dirent(name, isDir);
                dirent.parentPath = p;
                dirent.path = p;
                return dirent;
            }
            if (nodeEncoding(options) === "buffer") {
                return Buffer.from(name);
            }
            return name;
        });
    }

    function makeStats(info) {
        var dir = !!info.dir;
        var size = Number(info.size || 0);
        var mtime = Number(info.mtime || 0);
        var stats = {
            dev: 0,
            ino: 0,
            mode: dir ? 16877 : 33188,
            nlink: 1,
            uid: 1000,
            gid: 1000,
            rdev: 0,
            size: size,
            blksize: 4096,
            blocks: Math.ceil(size / 512),
            atimeMs: mtime,
            mtimeMs: mtime,
            ctimeMs: mtime,
            birthtimeMs: mtime,
            atime: new Date(mtime),
            mtime: new Date(mtime),
            ctime: new Date(mtime),
            birthtime: new Date(mtime),
            isFile: function () {
                return !dir;
            },
            isDirectory: function () {
                return dir;
            },
            isBlockDevice: function () {
                return false;
            },
            isCharacterDevice: function () {
                return false;
            },
            isSymbolicLink: function () {
                return false;
            },
            isFIFO: function () {
                return false;
            },
            isSocket: function () {
                return false;
            }
        };
        return stats;
    }

    function statSync(file) {
        var p = normalizePath(file);
        var raw = callBridge("fsStat", p);
        if (raw === null || raw === undefined) {
            throw fsError("ENOENT", "stat", p);
        }
        var info;
        try {
            info = JSON.parse(raw);
        } catch (e) {
            info = {};
        }
        return makeStats(info);
    }

    function lstatSync(file) {
        return statSync(file);
    }

    function unlinkSync(file) {
        var p = normalizePath(file);
        if (!callBridge("fsDelete", p, false)) {
            throw fsError("ENOENT", "unlink", p);
        }
        return undefined;
    }

    function rmSync(file, options) {
        var p = normalizePath(file);
        var recursive = !!(options && typeof options === "object" && options.recursive);
        if (options === true) {
            recursive = true;
        }
        if (!callBridge("fsDelete", p, recursive)) {
            var force = !!(options && typeof options === "object" && options.force);
            if (!force) {
                throw fsError("ENOENT", "rm", p);
            }
        }
        return undefined;
    }

    function rmdirSync(file, options) {
        var p = normalizePath(file);
        if (!callBridge("fsDelete", p, false)) {
            throw fsError("ENOENT", "rmdir", p);
        }
        return undefined;
    }

    function renameSync(from, to) {
        var source = normalizePath(from);
        var dest = normalizePath(to);
        if (!callBridge("fsRename", source, dest)) {
            throw fsError("EIO", "rename", source, dest);
        }
        return undefined;
    }

    function copyFileSync(from, to) {
        var source = normalizePath(from);
        var dest = normalizePath(to);
        if (!callBridge("fsCopy", source, dest)) {
            throw fsError("EIO", "copyfile", source, dest);
        }
        return undefined;
    }

    function realpathSync(file) {
        var p = normalizePath(file);
        if (!existsSync(p)) {
            throw fsError("ENOENT", "realpath", p);
        }
        return p;
    }

    function accessSync(file) {
        var p = normalizePath(file);
        if (!existsSync(p)) {
            throw fsError("ENOENT", "access", p);
        }
    }

    function mkdtempSync(prefix, options) {
        var base = normalizePath(prefix || path.posix.join(nodeOs.tmpdir(), "tmp-"));
        for (var i = 0; i < 20; i++) {
            var candidate = base + Math.random().toString(36).slice(2, 10);
            try {
                mkdirSync(candidate, {recursive: false});
                return candidate;
            } catch (e) {
            }
        }
        throw fsError("EEXIST", "mkdtemp", base);
    }

    function callbackify(fn, args) {
        var callback = args[args.length - 1];
        if (typeof callback !== "function") {
            return;
        }
        args = args.slice(0, -1);
        queueMicrotask(function () {
            try {
                var result = fn.apply(null, args);
                callback(null, result);
            } catch (e) {
                callback(e);
            }
        });
    }

    function readFile(file, options, callback) {
        if (typeof options === "function") {
            callback = options;
            options = null;
        }
        callbackify(readFileSync, [file, options, callback]);
    }

    function writeFile(file, data, options, callback) {
        if (typeof options === "function") {
            callback = options;
            options = null;
        }
        callbackify(writeFileSync, [file, data, options, callback]);
    }

    function appendFile(file, data, options, callback) {
        if (typeof options === "function") {
            callback = options;
            options = null;
        }
        callbackify(appendFileSync, [file, data, options, callback]);
    }

    function exists(file, callback) {
        callbackify(existsSync, [file, callback]);
    }

    function mkdir(dir, options, callback) {
        if (typeof options === "function") {
            callback = options;
            options = null;
        }
        callbackify(mkdirSync, [dir, options, callback]);
    }

    function readdir(dir, options, callback) {
        if (typeof options === "function") {
            callback = options;
            options = null;
        }
        callbackify(readdirSync, [dir, options, callback]);
    }

    function stat(file, options, callback) {
        if (typeof options === "function") {
            callback = options;
            options = null;
        }
        callbackify(statSync, [file, callback]);
    }

    function lstat(file, options, callback) {
        if (typeof options === "function") {
            callback = options;
            options = null;
        }
        callbackify(lstatSync, [file, callback]);
    }

    function unlink(file, callback) {
        callbackify(unlinkSync, [file, callback]);
    }

    function rm(file, options, callback) {
        if (typeof options === "function") {
            callback = options;
            options = null;
        }
        callbackify(rmSync, [file, options, callback]);
    }

    function rmdir(file, options, callback) {
        if (typeof options === "function") {
            callback = options;
            options = null;
        }
        callbackify(rmdirSync, [file, options, callback]);
    }

    function rename(from, to, callback) {
        callbackify(renameSync, [from, to, callback]);
    }

    function copyFile(from, to, flags, callback) {
        if (typeof flags === "function") {
            callback = flags;
        }
        callbackify(copyFileSync, [from, to, callback]);
    }

    function realpath(file, options, callback) {
        if (typeof options === "function") {
            callback = options;
            options = null;
        }
        callbackify(realpathSync, [file, callback]);
    }

    function access(file, mode, callback) {
        if (typeof mode === "function") {
            callback = mode;
            mode = 0;
        }
        callbackify(accessSync, [file, callback]);
    }

    function mkdtemp(prefix, options, callback) {
        if (typeof options === "function") {
            callback = options;
            options = null;
        }
        callbackify(mkdtempSync, [prefix, options, callback]);
    }

    function ReadStream(file, options) {
        EventEmitter.call(this);
        this.path = normalizePath(file);
        this.options = options || {};
        this.readable = true;
        var self = this;
        queueMicrotask(function () {
            try {
                var buffer = readFileSync(self.path, null);
                if (self.options.start !== undefined || self.options.end !== undefined) {
                    buffer = buffer.slice(self.options.start || 0, self.options.end === undefined ? buffer.length : self.options.end + 1);
                }
                if (self.options.encoding) {
                    self.emit("data", buffer.toString(self.options.encoding));
                } else {
                    self.emit("data", buffer);
                }
                self.emit("end");
                self.emit("close");
            } catch (e) {
                self.emit("error", e);
            }
        });
    }
    ReadStream.prototype = Object.create(EventEmitter.prototype);
    ReadStream.prototype.constructor = ReadStream;
    ReadStream.prototype.pause = function () {
        return this;
    };
    ReadStream.prototype.resume = function () {
        return this;
    };
    ReadStream.prototype.pipe = function (dest) {
        this.on("data", function (chunk) {
            dest.write(chunk);
        });
        this.on("end", function () {
            if (typeof dest.end === "function") {
                dest.end();
            }
        });
        return dest;
    };
    ReadStream.prototype.destroy = function () {
        this.readable = false;
        return this;
    };

    function WriteStream(file, options) {
        EventEmitter.call(this);
        this.path = normalizePath(file);
        this.options = options || {};
        this.chunks = [];
        this.bytesWritten = 0;
        this.writable = true;
    }
    WriteStream.prototype = Object.create(EventEmitter.prototype);
    WriteStream.prototype.constructor = WriteStream;
    WriteStream.prototype.write = function (chunk, encoding, callback) {
        if (typeof encoding === "function") {
            callback = encoding;
            encoding = null;
        }
        try {
            var buffer = toBuffer(chunk, encoding);
            this.chunks.push(buffer);
            this.bytesWritten += buffer.length;
            if (callback) {
                queueMicrotask(callback);
            }
            return true;
        } catch (e) {
            this.emit("error", e);
            return false;
        }
    };
    WriteStream.prototype.end = function (chunk, encoding, callback) {
        if (typeof chunk === "function") {
            callback = chunk;
            chunk = null;
        } else if (typeof encoding === "function") {
            callback = encoding;
            encoding = null;
        }
        if (chunk !== null && chunk !== undefined) {
            this.write(chunk, encoding);
        }
        this.writable = false;
        try {
            writeFileSync(this.path, Buffer.concat(this.chunks), this.options);
            if (callback) {
                queueMicrotask(callback);
            }
            this.emit("finish");
            this.emit("close");
        } catch (e) {
            this.emit("error", e);
        }
        return this;
    };
    WriteStream.prototype.destroy = function (err) {
        this.writable = false;
        if (err) {
            this.emit("error", err);
        }
        this.emit("close");
        return this;
    };

    var fs = {
        readFileSync: readFileSync,
        writeFileSync: writeFileSync,
        appendFileSync: appendFileSync,
        existsSync: existsSync,
        mkdirSync: mkdirSync,
        readdirSync: readdirSync,
        statSync: statSync,
        lstatSync: lstatSync,
        unlinkSync: unlinkSync,
        rmSync: rmSync,
        rmdirSync: rmdirSync,
        renameSync: renameSync,
        copyFileSync: copyFileSync,
        realpathSync: realpathSync,
        accessSync: accessSync,
        mkdtempSync: mkdtempSync,
        readFile: readFile,
        writeFile: writeFile,
        appendFile: appendFile,
        exists: exists,
        mkdir: mkdir,
        readdir: readdir,
        stat: stat,
        lstat: lstat,
        unlink: unlink,
        rm: rm,
        rmdir: rmdir,
        rename: rename,
        copyFile: copyFile,
        realpath: realpath,
        access: access,
        mkdtemp: mkdtemp,
        createReadStream: function (file, options) {
            return new ReadStream(file, options);
        },
        createWriteStream: function (file, options) {
            return new WriteStream(file, options);
        },
        watch: function () {
            return {
                close: function () {
                },
                on: function () {
                    return this;
                }
            };
        },
        constants: {
            F_OK: 0,
            R_OK: 4,
            W_OK: 2,
            X_OK: 1,
            O_RDONLY: 0,
            O_WRONLY: 1,
            O_RDWR: 2,
            O_CREAT: 64,
            O_EXCL: 128,
            O_TRUNC: 512,
            O_APPEND: 1024
        },
        Dirent: Dirent,
        Stats: function () {
        }
    };

    function promiseVersion(fn) {
        return function () {
            var args = Array.prototype.slice.call(arguments);
            return new Promise(function (resolve, reject) {
                args.push(function (err, value) {
                    if (err) {
                        reject(err);
                    } else {
                        resolve(value);
                    }
                });
                fn.apply(null, args);
            });
        };
    }

    fs.promises = {
        readFile: promiseVersion(readFile),
        writeFile: promiseVersion(writeFile),
        appendFile: promiseVersion(appendFile),
        mkdir: promiseVersion(mkdir),
        readdir: promiseVersion(readdir),
        stat: promiseVersion(stat),
        lstat: promiseVersion(lstat),
        unlink: promiseVersion(unlink),
        rm: promiseVersion(rm),
        rmdir: promiseVersion(rmdir),
        rename: promiseVersion(rename),
        copyFile: promiseVersion(copyFile),
        realpath: promiseVersion(realpath),
        access: promiseVersion(access),
        mkdtemp: promiseVersion(mkdtemp)
    };

    var processObj = {
        title: "Blockbench",
        browser: true,
        argv: ["blockbench"],
        execPath: ROOT + "/blockbench",
        execArgv: [],
        platform: "linux",
        arch: "arm64",
        version: "v20.0.0",
        versions: {
            node: "20.0.0",
            v8: "11.3.0",
            uv: "1.44.0",
            modules: "115"
        },
        release: {name: "node"},
        env: {
            HOME: ROOT,
            TMPDIR: ROOT + "/tmp",
            TEMP: ROOT + "/tmp",
            TMP: ROOT + "/tmp",
            USER: "blockbench",
            USERNAME: "blockbench",
            SHELL: "/bin/sh",
            PATH: ROOT + ":/system/bin:/system/xbin",
            PWD: ROOT,
            APPDATA: ROOT,
            LOCALAPPDATA: ROOT,
            USERPROFILE: ROOT,
            NODE_ENV: "production",
            LANG: "es_MX.UTF-8"
        },
        cwd: function () {
            return currentCwd;
        },
        chdir: function (dir) {
            var p = normalizePath(dir);
            if (!existsSync(p)) {
                throw fsError("ENOENT", "chdir", p);
            }
            currentCwd = p;
        },
        nextTick: function (fn) {
            var args = Array.prototype.slice.call(arguments, 1);
            queueMicrotask(function () {
                fn.apply(null, args);
            });
        },
        hrtime: function (previous) {
            var now = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
            var seconds = Math.floor(now / 1000);
            var nanos = Math.floor((now % 1000) * 1e6);
            if (previous && typeof previous[0] === "number") {
                seconds -= previous[0];
                nanos -= previous[1];
                if (nanos < 0) {
                    seconds -= 1;
                    nanos += 1e9;
                }
            }
            return [seconds, nanos];
        },
        uptime: function () {
            return 0;
        },
        memoryUsage: function () {
            return {rss: 0, heapTotal: 0, heapUsed: 0, external: 0};
        },
        on: function () {
            return processObj;
        },
        once: function () {
            return processObj;
        },
        off: function () {
            return processObj;
        },
        addListener: function () {
            return processObj;
        },
        removeListener: function () {
            return processObj;
        },
        removeAllListeners: function () {
            return processObj;
        },
        emit: function () {
            return false;
        },
        emitWarning: function () {
        },
        exit: function () {
        },
        abort: function () {
            throw new Error("process.abort is not supported");
        },
        kill: function () {
            return false;
        },
        umask: function () {
            return 0;
        },
        getuid: function () {
            return 1000;
        },
        getgid: function () {
            return 1000;
        }
    };
    processObj.hrtime.bigint = function () {
        var diff = processObj.hrtime();
        return BigInt(diff[0]) * 1000000000n + BigInt(diff[1]);
    };

    var nodeOs = {
        EOL: "\n",
        platform: function () {
            return "linux";
        },
        type: function () {
            return "Linux";
        },
        arch: function () {
            return "arm64";
        },
        release: function () {
            return "6.1.0-android";
        },
        version: function () {
            return "#1 SMP Android";
        },
        machine: function () {
            return "aarch64";
        },
        homedir: function () {
            return ROOT;
        },
        tmpdir: function () {
            return ROOT + "/tmp";
        },
        hostname: function () {
            return "android";
        },
        userInfo: function () {
            return {
                uid: 1000,
                gid: 1000,
                username: "blockbench",
                homedir: ROOT,
                shell: "/bin/sh"
            };
        },
        cpus: function () {
            return [{
                model: "ARMv8 Processor",
                speed: 2000,
                times: {user: 0, nice: 0, sys: 0, idle: 0, irq: 0}
            }];
        },
        totalmem: function () {
            return 8 * 1024 * 1024 * 1024;
        },
        freemem: function () {
            return 4 * 1024 * 1024 * 1024;
        },
        networkInterfaces: function () {
            return {};
        },
        uptime: function () {
            return 0;
        },
        loadavg: function () {
            return [0, 0, 0];
        },
        endianness: function () {
            return "LE";
        },
        constants: {
            signals: {},
            errno: {},
            priority: {}
        }
    };

    function toBytes(value) {
        if (Buffer.isBuffer(value)) {
            return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        }
        if (value instanceof Uint8Array) {
            return value;
        }
        if (value instanceof ArrayBuffer) {
            return new Uint8Array(value);
        }
        if (typeof value === "string") {
            return new Uint8Array(Buffer.from(value));
        }
        return new Uint8Array(toBuffer(value));
    }

    function zlibSync(name, input, options) {
        var bytes = toBytes(input);
        var level = options && typeof options === "object" && options.level !== undefined ? options.level : undefined;
        var result;
        if (name === "gzip") {
            result = pako.gzip(bytes, level === undefined ? undefined : {level: level});
        } else if (name === "gunzip") {
            result = pako.ungzip(bytes);
        } else if (name === "deflate") {
            result = pako.deflate(bytes, level === undefined ? undefined : {level: level});
        } else if (name === "inflate") {
            result = pako.inflate(bytes);
        } else if (name === "deflateRaw") {
            result = pako.deflateRaw(bytes, level === undefined ? undefined : {level: level});
        } else {
            result = pako.inflateRaw(bytes);
        }
        return Buffer.from(result);
    }

    function zlibAsync(name, input, options, callback) {
        if (typeof options === "function") {
            callback = options;
            options = null;
        }
        queueMicrotask(function () {
            try {
                callback(null, zlibSync(name, input, options));
            } catch (e) {
                callback(e);
            }
        });
    }

    var zlib = {
        gzipSync: function (input, options) {
            return zlibSync("gzip", input, options);
        },
        gunzipSync: function (input, options) {
            return zlibSync("gunzip", input, options);
        },
        deflateSync: function (input, options) {
            return zlibSync("deflate", input, options);
        },
        inflateSync: function (input, options) {
            return zlibSync("inflate", input, options);
        },
        deflateRawSync: function (input, options) {
            return zlibSync("deflateRaw", input, options);
        },
        inflateRawSync: function (input, options) {
            return zlibSync("inflateRaw", input, options);
        },
        gzip: function (input, options, callback) {
            zlibAsync("gzip", input, options, callback);
        },
        gunzip: function (input, options, callback) {
            zlibAsync("gunzip", input, options, callback);
        },
        deflate: function (input, options, callback) {
            zlibAsync("deflate", input, options, callback);
        },
        inflate: function (input, options, callback) {
            zlibAsync("inflate", input, options, callback);
        },
        deflateRaw: function (input, options, callback) {
            zlibAsync("deflateRaw", input, options, callback);
        },
        inflateRaw: function (input, options, callback) {
            zlibAsync("inflateRaw", input, options, callback);
        },
        constants: {
            Z_NO_FLUSH: 0,
            Z_SYNC_FLUSH: 2,
            Z_FULL_FLUSH: 3,
            Z_FINISH: 4,
            Z_DEFAULT_COMPRESSION: -1,
            Z_BEST_SPEED: 1,
            Z_BEST_COMPRESSION: 9
        }
    };

    function hashFactory(algorithm) {
        var normalized = String(algorithm || "").toLowerCase().replace(/-/g, "");
        var chunks = [];
        var hash = {
            update: function (data, encoding) {
                chunks.push(toBuffer(data, encoding));
                return hash;
            },
            digest: function (encoding) {
                var data = Buffer.concat(chunks);
                var bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
                var result;
                if (normalized === "sha1") {
                    result = Buffer.from(sha1(bytes), "hex");
                } else if (normalized === "sha256") {
                    result = Buffer.from(sha256(bytes), "hex");
                } else {
                    throw new Error("Unsupported hash algorithm: " + algorithm);
                }
                if (encoding === "hex") {
                    return result.toString("hex");
                }
                if (encoding === "base64") {
                    return result.toString("base64");
                }
                return result;
            }
        };
        return hash;
    }

    function randomBytes(size, callback) {
        var buffer = Buffer.alloc(size);
        var target = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
        if (window.crypto && window.crypto.getRandomValues) {
            window.crypto.getRandomValues(target);
        } else {
            for (var i = 0; i < target.length; i++) {
                target[i] = Math.floor(Math.random() * 256);
            }
        }
        if (typeof callback === "function") {
            queueMicrotask(function () {
                callback(null, buffer);
            });
        }
        return buffer;
    }

    var cryptoObj = {
        createHash: hashFactory,
        randomBytes: randomBytes,
        randomUUID: function () {
            if (window.crypto && window.crypto.randomUUID) {
                return window.crypto.randomUUID();
            }
            var bytes = randomBytes(16);
            bytes[6] = (bytes[6] & 15) | 64;
            bytes[8] = (bytes[8] & 63) | 128;
            var hex = bytes.toString("hex");
            return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" +
                hex.slice(16, 20) + "-" + hex.slice(20);
        },
        webcrypto: window.crypto || null,
        getRandomValues: function (array) {
            return window.crypto.getRandomValues(array);
        },
        timingSafeEqual: function (a, b) {
            if (a.length !== b.length) {
                return false;
            }
            var result = 0;
            for (var i = 0; i < a.length; i++) {
                result |= a[i] ^ b[i];
            }
            return result === 0;
        }
    };

    var clipboardObj = {
        writeText: function (text) {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                return navigator.clipboard.writeText(String(text));
            }
            var area = document.createElement("textarea");
            area.value = String(text);
            area.style.position = "fixed";
            area.style.opacity = "0";
            document.body.appendChild(area);
            area.select();
            try {
                document.execCommand("copy");
            } catch (e) {
            }
            document.body.removeChild(area);
            return Promise.resolve();
        },
        readText: function () {
            if (navigator.clipboard && navigator.clipboard.readText) {
                return navigator.clipboard.readText();
            }
            return Promise.resolve("");
        }
    };

    var shellObj = {
        openExternal: function (url) {
            if (bridge && bridge.openUrl) {
                bridge.openUrl(String(url));
            } else {
                window.open(String(url), "_blank");
            }
            return Promise.resolve();
        },
        openPath: function (file) {
            try {
                if (bridge && bridge.openFile) {
                    bridge.openFile(normalizePath(file));
                    return Promise.resolve("");
                }
                if (bridge && bridge.toast) {
                    bridge.toast("Abrir archivo no disponible: " + normalizePath(file));
                }
                return Promise.resolve("openFile unavailable");
            } catch (e) {
                return Promise.resolve(e.message);
            }
        },
        showItemInFolder: function (file) {
            if (bridge && bridge.toast) {
                bridge.toast(normalizePath(file));
            }
        },
        trashItem: function (file) {
            try {
                rmSync(file, {recursive: true, force: true});
                return Promise.resolve();
            } catch (e) {
                return Promise.reject(e);
            }
        }
    };

    var appObj = {
        getPath: function (name) {
            if (name === "userData" || name === "appData" || name === "home" || name === "temp") {
                return name === "temp" ? ROOT + "/tmp" : ROOT;
            }
            if (name === "downloads" || name === "documents" || name === "desktop") {
                return ROOT;
            }
            return ROOT;
        },
        getVersion: function () {
            return "5.2.4";
        },
        getName: function () {
            return "Blockbench";
        },
        getAppPath: function () {
            return ROOT;
        },
        isPackaged: true,
        whenReady: function () {
            return Promise.resolve();
        },
        on: function () {
            return appObj;
        },
        once: function () {
            return appObj;
        },
        quit: function () {
        },
        relaunch: function () {
        },
        exit: function () {
        }
    };

    var dialogObj = {
        showMessageBox: function (options) {
            var message = options && (options.message || options.detail) || "";
            if (options && options.type === "question" || options && options.buttons && options.buttons.length > 1) {
                return Promise.resolve({response: window.confirm(message) ? 0 : 1});
            }
            window.alert(message);
            return Promise.resolve({response: 0});
        },
        showErrorBox: function (title, content) {
            window.alert((title ? title + "\n" : "") + content);
        },
        showOpenDialog: function () {
            return Promise.resolve({canceled: true, filePaths: []});
        },
        showSaveDialog: function () {
            return Promise.resolve({canceled: true});
        }
    };

    var electronObj = {
        app: appObj,
        shell: shellObj,
        dialog: dialogObj,
        clipboard: clipboardObj,
        ipcRenderer: {
            send: function () {
            },
            invoke: function () {
                return Promise.resolve(null);
            },
            on: function () {
            },
            once: function () {
            },
            removeListener: function () {
            }
        }
    };

    function unsupported(name) {
        return function () {
            throw new Error(name + " is not supported on the Android build");
        };
    }

    var childProcess = {
        spawn: unsupported("child_process.spawn"),
        spawnSync: unsupported("child_process.spawnSync"),
        exec: unsupported("child_process.exec"),
        execSync: unsupported("child_process.execSync"),
        execFile: unsupported("child_process.execFile"),
        execFileSync: unsupported("child_process.execFileSync"),
        fork: unsupported("child_process.fork")
    };

    function netStub(name) {
        return function () {
            var emitter = new EventEmitter();
            queueMicrotask(function () {
                emitter.emit("error", new Error(name + " is not supported on the Android build"));
            });
            emitter.write = function () {
                return false;
            };
            emitter.end = function () {
                return emitter;
            };
            emitter.destroy = function () {
                return emitter;
            };
            return emitter;
        };
    }

    var net = {
        connect: netStub("net.connect"),
        createConnection: netStub("net.createConnection"),
        createServer: netStub("net.createServer"),
        Socket: netStub("net.Socket"),
        isIP: function () {
            return 0;
        },
        isIPv4: function () {
            return false;
        },
        isIPv6: function () {
            return false;
        }
    };

    var urlObj = {
        URL: URL,
        URLSearchParams: URLSearchParams,
        fileURLToPath: function (value) {
            var parsed = new URL(String(value));
            return decodeURIComponent(parsed.pathname);
        },
        pathToFileURL: function (value) {
            var p = String(value);
            if (p.charAt(0) !== "/") {
                p = "/" + p;
            }
            return new URL("file://" + p.split("/").map(encodeURIComponent).join("/"));
        },
        format: function (value) {
            return String(value);
        },
        parse: function (value) {
            var parsed = new URL(String(value));
            return {
                protocol: parsed.protocol,
                host: parsed.host,
                hostname: parsed.hostname,
                port: parsed.port,
                pathname: parsed.pathname,
                search: parsed.search,
                query: parsed.search.replace(/^\?/, ""),
                hash: parsed.hash
            };
        },
        resolve: function () {
            return path.posix.resolve.apply(path.posix, arguments);
        }
    };

    var querystring = {
        stringify: function (obj) {
            var params = new URLSearchParams();
            Object.keys(obj || {}).forEach(function (key) {
                var value = obj[key];
                if (Array.isArray(value)) {
                    value.forEach(function (item) {
                        params.append(key, item);
                    });
                } else {
                    params.append(key, value);
                }
            });
            return params.toString();
        },
        parse: function (value) {
            var result = {};
            new URLSearchParams(String(value || "")).forEach(function (v, k) {
                if (result[k] === undefined) {
                    result[k] = v;
                } else if (Array.isArray(result[k])) {
                    result[k].push(v);
                } else {
                    result[k] = [result[k], v];
                }
            });
            return result;
        },
        encode: encodeURIComponent,
        decode: decodeURIComponent,
        escape: encodeURIComponent,
        unescape: decodeURIComponent
    };

    var moduleObj = {
        createRequire: function () {
            return requireModule;
        },
        builtinModules: [],
        _cache: {},
        Module: function () {
        }
    };

    var streamObj = {
        Stream: EventEmitter,
        Readable: EventEmitter,
        Writable: EventEmitter,
        Duplex: EventEmitter,
        Transform: EventEmitter,
        PassThrough: EventEmitter,
        finished: function (stream, callback) {
            if (typeof callback === "function") {
                queueMicrotask(function () {
                    callback(null);
                });
            }
        },
        pipeline: function () {
            var args = Array.prototype.slice.call(arguments);
            var callback = args[args.length - 1];
            if (typeof callback === "function") {
                queueMicrotask(function () {
                    callback(null);
                });
            }
        }
    };

    var timers = {
        setTimeout: window.setTimeout.bind(window),
        clearTimeout: window.clearTimeout.bind(window),
        setInterval: window.setInterval.bind(window),
        clearInterval: window.clearInterval.bind(window),
        setImmediate: function (fn) {
            return window.setTimeout(fn, 0);
        },
        clearImmediate: function (id) {
            window.clearTimeout(id);
        }
    };

    function requireModule(id) {
        var name = String(id || "").replace(/^node:/, "");
        switch (name) {
            case "fs":
                return fs;
            case "fs/promises":
                return fs.promises;
            case "original-fs":
                return fs;
            case "path":
            case "path/posix":
                return path;
            case "path/win32":
                return path;
            case "os":
                return nodeOs;
            case "crypto":
                return cryptoObj;
            case "zlib":
                return zlib;
            case "buffer":
                return {Buffer: Buffer, SlowBuffer: Buffer, INSPECT_MAX_BYTES: 50};
            case "events":
                return EventEmitter;
            case "util":
                return nodeUtil;
            case "assert":
            case "assert/strict":
                return nodeAssert;
            case "process":
                return processObj;
            case "timers":
                return timers;
            case "timers/promises":
                return {
                    setTimeout: function (delay) {
                        return new Promise(function (resolve) {
                            window.setTimeout(resolve, delay || 0);
                        });
                    },
                    setImmediate: function () {
                        return Promise.resolve();
                    }
                };
            case "child_process":
                return childProcess;
            case "net":
            case "tls":
                return net;
            case "electron":
            case "@electron/remote":
                return electronObj;
            case "clipboard":
                return clipboardObj;
            case "shell":
                return shellObj;
            case "module":
                return moduleObj;
            case "url":
                return urlObj;
            case "querystring":
                return querystring;
            case "stream":
                return streamObj;
            case "string_decoder":
                return {
                    StringDecoder: function (encoding) {
                        this.encoding = encoding || "utf8";
                        this.write = function (buffer) {
                            return Buffer.from(buffer).toString(this.encoding);
                        };
                        this.end = function () {
                            return "";
                        };
                    }
                };
            case "async_hooks":
                return {
                    createHook: function () {
                        return {enable: function () {}, disable: function () {}};
                    },
                    AsyncLocalStorage: function () {
                        this.run = function (store, callback) {
                            return callback();
                        };
                        this.getStore = function () {
                            return undefined;
                        };
                    }
                };
            case "worker_threads":
                return {
                    isMainThread: true,
                    parentPort: null,
                    workerData: null,
                    Worker: unsupported("worker_threads.Worker")
                };
            case "dns":
                return {
                    lookup: unsupported("dns.lookup"),
                    resolve: unsupported("dns.resolve")
                };
            case "http":
            case "https":
                return {
                    request: netStub(name + ".request"),
                    get: netStub(name + ".get"),
                    createServer: netStub(name + ".createServer")
                };
            default:
                throw new Error("Cannot find module '" + id + "'");
        }
    }
    requireModule.resolve = function (id) {
        return String(id);
    };
    requireModule.cache = {};
    requireModule.main = undefined;
    requireModule.require = requireModule;

    window.BBNodeRequire = requireModule;
    window.requireNode = requireModule;
    window.process = processObj;
    window.setImmediate = timers.setImmediate;
    window.clearImmediate = timers.clearImmediate;
    window.__dirname = ROOT + "/plugins";
    window.__filename = ROOT + "/plugins/plugin.js";
    window.global = window;

    try {
        if (!existsSync(ROOT + "/tmp")) {
            mkdirSync(ROOT + "/tmp", {recursive: true});
        }
    } catch (e) {
    }

    window.__bbNodeShimReady = true;
})();
