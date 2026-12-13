(function (root) {
	'use strict';
	const BB = root.BBModelConverter = root.BBModelConverter || {};
	const INPUT_EXTENSIONS = BB.INPUT_EXTENSIONS;
	const MODEL_PRIORITY = BB.MODEL_PRIORITY;

	function isModelFile(file) {
		return !!file && INPUT_EXTENSIONS.indexOf(BB.fileExt(file.name)) >= 0;
	}

	function pickMainFile(files) {
		const models = (files || []).filter(isModelFile);
		models.sort((a, b) => {
			const pa = MODEL_PRIORITY[BB.fileExt(a.name)] === undefined ? 99 : MODEL_PRIORITY[BB.fileExt(a.name)];
			const pb = MODEL_PRIORITY[BB.fileExt(b.name)] === undefined ? 99 : MODEL_PRIORITY[BB.fileExt(b.name)];
			return pa - pb;
		});
		return models[0] || null;
	}

	function tick() {
		return new Promise(resolve => setTimeout(resolve, 16));
	}

	function initUI() {
		const byId = id => document.getElementById(id);
		const dropZone = byId('drop_zone');
		const fileInput = byId('file_input');
		const filesPanel = byId('files_panel');
		const fileList = byId('file_list');
		const mainFileRow = byId('main_file_row');
		const mainFileSelect = byId('main_file_select');
		const outputFormat = byId('output_format');
		const stlAsciiRow = byId('stl_ascii_row');
		const stlAscii = byId('stl_ascii');
		const keepColors = byId('keep_colors');
		const formatHelp = byId('format_help');
		const convertButton = byId('convert_button');
		const saveButton = byId('save_button');
		const status = byId('status');
		const result = byId('result');
		const resultName = byId('result_name');
		const resultMeta = byId('result_meta');
		const clearButton = byId('clear_files');
		const state = {files: [], mainFile: null, result: null, busy: false};
		const prefsKey = 'bb_converter_prefs';

		const loadPrefs = () => {
			try {
				const raw = localStorage.getItem(prefsKey);
				return raw ? JSON.parse(raw) : null;
			} catch (error) {
				return null;
			}
		};
		const savePrefs = () => {
			try {
				localStorage.setItem(prefsKey, JSON.stringify({
					format: outputFormat.value,
					stlAscii: !!stlAscii.checked,
					keepColors: !!keepColors.checked
				}));
			} catch (error) {
			}
		};
		const applyPrefs = () => {
			const prefs = loadPrefs();
			if (!prefs) return;
			if (prefs.format && outputFormat.querySelector('option[value="' + prefs.format + '"]')) outputFormat.value = prefs.format;
			if (typeof prefs.stlAscii === 'boolean') stlAscii.checked = prefs.stlAscii;
			if (typeof prefs.keepColors === 'boolean') keepColors.checked = prefs.keepColors;
		};

		const help = {
			glb: 'Archivo único con geometría, materiales y colores. Es la opción más cómoda para móvil y motores 3D.',
			gltf: 'JSON con la geometría incrustada en base64. Puede ocupar más que GLB. No se incluyen texturas externas.',
			obj: 'Texto compatible con casi cualquier programa. Conserva geometría, UV y normales, pero no texturas.',
			stl: 'Solo geometría para impresión 3D. No conserva materiales ni coordenadas UV.',
			ply: 'Malla con normales, UV y colores de vértice. Útil para escaneos y nubes de puntos con caras.',
			dae: 'Collada, para intercambio entre programas 3D. Se exporta una malla combinada.'
		};

		const setStatus = (message, kind) => {
			status.textContent = message || '';
			status.className = 'status' + (kind ? ' ' + kind : '');
		};
		const refreshConvert = () => {
			convertButton.disabled = state.busy || !state.mainFile;
		};
		const setBusy = busy => {
			state.busy = busy;
			convertButton.textContent = busy ? 'Convirtiendo…' : 'Convertir';
			clearButton.disabled = busy;
			refreshConvert();
		};

		const clearResult = () => {
			state.result = null;
			result.hidden = true;
			saveButton.disabled = true;
		};

		const renderFiles = () => {
			const models = state.files.filter(isModelFile);
			if (state.mainFile && state.files.indexOf(state.mainFile) < 0) state.mainFile = null;
			if (!state.mainFile && models.length) state.mainFile = pickMainFile(models);
			filesPanel.hidden = state.files.length === 0;
			mainFileRow.hidden = models.length < 2;
			mainFileSelect.replaceChildren();
			for (const file of models) {
				const option = document.createElement('option');
				option.value = String(state.files.indexOf(file));
				option.textContent = file.name;
				mainFileSelect.appendChild(option);
			}
			if (state.mainFile) mainFileSelect.value = String(state.files.indexOf(state.mainFile));
			fileList.replaceChildren();
			for (const file of state.files) {
				const row = document.createElement('div');
				row.className = 'file_row';
				const dot = document.createElement('span');
				dot.className = 'file_dot' + (file === state.mainFile ? ' main' : '');
				const name = document.createElement('span');
				name.className = 'file_name';
				name.textContent = file.name;
				name.title = file.name;
				const size = document.createElement('span');
				size.className = 'file_size';
				size.textContent = BB.formatBytes(file.size);
				const remove = document.createElement('button');
				remove.type = 'button';
				remove.className = 'file_remove';
				remove.title = 'Quitar archivo';
				remove.textContent = '×';
				remove.addEventListener('click', () => {
					state.files = state.files.filter(item => item !== file);
					if (state.mainFile === file) state.mainFile = null;
					clearResult();
					renderFiles();
					updateOutput();
				});
				row.append(dot, name, size, remove);
				fileList.appendChild(row);
			}
			refreshConvert();
		};

		const addFiles = files => {
			const incoming = Array.from(files || []);
			if (!incoming.length) return;
			const existing = new Set(state.files.map(file => file.name + '|' + file.size + '|' + file.lastModified));
			const addedModels = [];
			let added = false;
			for (const file of incoming) {
				const key = file.name + '|' + file.size + '|' + file.lastModified;
				if (existing.has(key)) continue;
				existing.add(key);
				state.files.push(file);
				added = true;
				if (isModelFile(file)) addedModels.push(file);
			}
			if (!added) return;
			if (addedModels.length) state.mainFile = pickMainFile(addedModels);
			clearResult();
			renderFiles();
			updateOutput();
			setStatus(state.mainFile ? 'Modelo listo: ' + state.mainFile.name : 'Añade un archivo de modelo compatible.', state.mainFile ? 'ok' : '');
		};

		const updateOutput = () => {
			stlAsciiRow.hidden = outputFormat.value !== 'stl';
			formatHelp.textContent = help[outputFormat.value] || '';
			saveButton.disabled = !state.result || state.busy;
		};

		const convert = async () => {
			if (!state.mainFile || state.busy) return;
			clearResult();
			setBusy(true);
			setStatus('Leyendo ' + state.mainFile.name + '…', 'working');
			await tick();
			try {
				const model = await BB.parseModelFile(state.mainFile, state.files);
				setStatus('Preparando la conversión…', 'working');
				await tick();
				const output = BB.serializeModel(model, outputFormat.value, {
					stlAscii: stlAscii.checked,
					keepColors: keepColors.checked
				});
				const inputExtension = BB.fileExt(state.mainFile.name);
				const suffix = inputExtension === output.ext ? '-convertido' : '';
				const filename = BB.safeFilename(BB.fileBase(state.mainFile.name)) + suffix + '.' + output.ext;
				const blob = new Blob([output.data], {type: output.mime});
				state.result = {blob, filename, size: blob.size};
				resultName.textContent = filename;
				const triangleCount = model.meshes.reduce((sum, mesh) => sum + Math.floor((mesh.indices ? mesh.indices.length : mesh.positions.length / 3) / 3), 0);
				resultMeta.textContent = BB.formatBytes(blob.size) + ' · ' + model.meshes.length + (model.meshes.length === 1 ? ' malla' : ' mallas') + ' · ' + triangleCount.toLocaleString('es') + ' triángulos';
				result.hidden = false;
				setStatus('Conversión terminada. Pulsa «Guardar en Descargas».', 'ok');
			} catch (error) {
				console.error(error);
				setStatus(error && error.message ? error.message : 'No se pudo convertir el modelo.', 'error');
			} finally {
				setBusy(false);
				updateOutput();
			}
		};

		const blobToBase64 = blob => new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => {
				const value = String(reader.result || '');
				const comma = value.indexOf(',');
				resolve(comma >= 0 ? value.slice(comma + 1) : '');
			};
			reader.onerror = () => reject(reader.error || new Error('No se pudo leer el archivo convertido'));
			reader.readAsDataURL(blob);
		});

		const getBridge = () => {
			try {
				if (root.AndroidBridge) return root.AndroidBridge;
			} catch (error) {
			}
			try {
				if (typeof parent !== 'undefined' && parent.AndroidBridge) return parent.AndroidBridge;
			} catch (error) {
			}
			return null;
		};

		const saveResult = async () => {
			if (!state.result || state.busy) return;
			const bridge = getBridge();
			if (bridge && bridge.saveFile) {
				setStatus('Guardando en Descargas…', 'working');
				try {
					const base64 = await blobToBase64(state.result.blob);
					bridge.saveFile(state.result.filename, base64);
					setStatus('Guardado en Descargas: ' + state.result.filename, 'ok');
				} catch (error) {
					setStatus(error && error.message ? error.message : 'No se pudo guardar el archivo.', 'error');
				}
				return;
			}
			const url = URL.createObjectURL(state.result.blob);
			const anchor = document.createElement('a');
			anchor.href = url;
			anchor.download = state.result.filename;
			document.body.appendChild(anchor);
			anchor.click();
			anchor.remove();
			setTimeout(() => URL.revokeObjectURL(url), 60000);
			setStatus('Descarga iniciada: ' + state.result.filename, 'ok');
		};

		fileInput.addEventListener('change', event => {
			addFiles(event.target.files);
			fileInput.value = '';
		});
		clearButton.addEventListener('click', () => {
			state.files = [];
			state.mainFile = null;
			state.result = null;
			result.hidden = true;
			renderFiles();
			updateOutput();
			setStatus('', '');
		});
		mainFileSelect.addEventListener('change', () => {
			const file = state.files[Number(mainFileSelect.value)];
			if (file) {
				state.mainFile = file;
				clearResult();
				renderFiles();
				updateOutput();
			}
		});
		outputFormat.addEventListener('change', () => {
			clearResult();
			updateOutput();
			savePrefs();
		});
		stlAscii.addEventListener('change', () => {
			clearResult();
			updateOutput();
			savePrefs();
		});
		keepColors.addEventListener('change', () => {
			updateOutput();
			savePrefs();
		});
		convertButton.addEventListener('click', convert);
		saveButton.addEventListener('click', saveResult);
		for (const eventName of ['dragenter', 'dragover']) {
			dropZone.addEventListener(eventName, event => {
				event.preventDefault();
				dropZone.classList.add('active');
			});
		}
		dropZone.addEventListener('dragleave', event => {
			event.preventDefault();
			dropZone.classList.remove('active');
		});
		dropZone.addEventListener('drop', event => {
			event.preventDefault();
			dropZone.classList.remove('active');
			addFiles(event.dataTransfer && event.dataTransfer.files);
		});

		applyPrefs();
		renderFiles();
		updateOutput();
	}

	if (typeof document !== 'undefined' && document.addEventListener) {
		document.addEventListener('DOMContentLoaded', initUI);
	}

	Object.assign(BB, {isModelFile, pickMainFile, tick});
})(typeof globalThis !== 'undefined' ? globalThis : this);
