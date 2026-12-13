(function (root) {
	'use strict';
	const BB = root.BBModelConverter = root.BBModelConverter || {};
	const INPUT_EXTENSIONS = ['glb', 'gltf', 'dae', 'obj', 'stl', 'ply'];
	const MODEL_PRIORITY = {glb: 0, gltf: 1, dae: 2, obj: 3, stl: 4, ply: 5};
	const TEXT_DECODER = new TextDecoder('utf-8');
	const TEXT_ENCODER = new TextEncoder();

	function fileExt(name) {
		const clean = String(name || '').split(/[\\/]/).pop() || '';
		const dot = clean.lastIndexOf('.');
		return dot >= 0 ? clean.slice(dot + 1).toLowerCase() : '';
	}

	function fileBase(name) {
		const clean = String(name || 'modelo').split(/[\\/]/).pop() || 'modelo';
		const dot = clean.lastIndexOf('.');
		return dot > 0 ? clean.slice(0, dot) : clean;
	}

	function formatBytes(value) {
		const bytes = Number(value) || 0;
		if (bytes < 1024) return bytes + ' B';
		if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1).replace('.0', '') + ' KB';
		return (bytes / (1024 * 1024)).toFixed(1).replace('.0', '') + ' MB';
	}

	function formatNumber(value) {
		if (!Number.isFinite(value)) return '0';
		const rounded = Math.round(value * 1000000) / 1000000;
		return String(rounded);
	}

	function clamp(value, min, max) {
		return Math.min(max, Math.max(min, value));
	}

	function safeFilename(value) {
		return String(value || 'modelo').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || 'modelo';
	}

	function sanitizeObjName(value) {
		return String(value || 'mesh').replace(/\s+/g, '_').replace(/[^\w.-]+/g, '_') || 'mesh';
	}

	function toArrayBuffer(data) {
		if (data instanceof ArrayBuffer) return data;
		if (ArrayBuffer.isView(data)) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
		throw new Error('Los datos del modelo no son válidos');
	}

	function toUint32(values) {
		return values instanceof Uint32Array ? values : Uint32Array.from(values);
	}

	function toUint8(typedArray) {
		return new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
	}

	function emptyModel(name) {
		return {name: name || 'modelo', meshes: []};
	}

	function resolveOBJIndex(value, count) {
		const index = parseInt(value, 10);
		if (!Number.isFinite(index)) return -1;
		return index < 0 ? count + index : index - 1;
	}

	function parseOBJText(text, name) {
		const sourcePositions = [];
		const sourceNormals = [];
		const sourceUvs = [];
		const positions = [];
		const normals = [];
		const uvs = [];
		const indices = [];
		const vertexMap = new Map();
		let hasNormals = false;
		let missingNormals = false;
		let hasUvs = false;
		let meshName = name || 'obj';
		const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');

		for (const rawLine of lines) {
			const line = rawLine.trim();
			if (!line || line.charAt(0) === '#') continue;
			const parts = line.split(/\s+/);
			const command = parts[0];
			if (command === 'v' && parts.length >= 4) {
				sourcePositions.push(Number(parts[1]), Number(parts[2]), Number(parts[3]));
			} else if (command === 'vn' && parts.length >= 4) {
				sourceNormals.push(Number(parts[1]), Number(parts[2]), Number(parts[3]));
			} else if (command === 'vt' && parts.length >= 3) {
				sourceUvs.push(Number(parts[1]), Number(parts[2]));
			} else if ((command === 'o' || command === 'g') && parts[1]) {
				meshName = parts.slice(1).join(' ');
			} else if (command === 'f' && parts.length >= 4) {
				const face = [];
				for (let i = 1; i < parts.length; i++) {
					const fields = parts[i].split('/');
					const positionIndex = resolveOBJIndex(fields[0], sourcePositions.length / 3);
					if (positionIndex < 0 || positionIndex * 3 + 2 >= sourcePositions.length) continue;
					let uvIndex = fields.length > 1 && fields[1] ? resolveOBJIndex(fields[1], sourceUvs.length / 2) : -1;
					let normalIndex = fields.length > 2 && fields[2] ? resolveOBJIndex(fields[2], sourceNormals.length / 3) : -1;
					if (uvIndex >= 0 && uvIndex * 2 + 1 >= sourceUvs.length) uvIndex = -1;
					if (normalIndex >= 0 && normalIndex * 3 + 2 >= sourceNormals.length) normalIndex = -1;
					if (uvIndex >= 0) hasUvs = true;
					if (normalIndex >= 0) hasNormals = true;
					else missingNormals = true;
					const key = positionIndex + '/' + uvIndex + '/' + normalIndex;
					let target = vertexMap.get(key);
					if (target === undefined) {
						target = positions.length / 3;
						vertexMap.set(key, target);
						positions.push(
							sourcePositions[positionIndex * 3],
							sourcePositions[positionIndex * 3 + 1],
							sourcePositions[positionIndex * 3 + 2]
						);
						if (uvIndex >= 0) uvs.push(sourceUvs[uvIndex * 2], sourceUvs[uvIndex * 2 + 1]);
						else uvs.push(0, 0);
						if (normalIndex >= 0) {
							normals.push(
								sourceNormals[normalIndex * 3],
								sourceNormals[normalIndex * 3 + 1],
								sourceNormals[normalIndex * 3 + 2]
							);
						} else {
							normals.push(0, 0, 0);
						}
					}
					face.push(target);
				}
				for (let i = 1; i + 1 < face.length; i++) indices.push(face[0], face[i], face[i + 1]);
			}
		}

		if (!positions.length) throw new Error('El archivo OBJ no contiene caras válidas');
		return {
			name: meshName,
			meshes: [{
				name: meshName,
				positions: new Float32Array(positions),
				normals: hasNormals && !missingNormals ? new Float32Array(normals) : null,
				uvs: hasUvs ? new Float32Array(uvs) : null,
				indices: toUint32(indices),
				materialColor: null
			}]
		};
	}

	function parseSTLBuffer(buffer, name) {
		const data = toArrayBuffer(buffer);
		const head = TEXT_DECODER.decode(new Uint8Array(data, 0, Math.min(data.byteLength, 256)));
		const view = new DataView(data);
		const triangleCount = data.byteLength >= 84 ? view.getUint32(80, true) : 0;
		const binaryLength = 84 + triangleCount * 50;
		const looksAscii = /^\s*solid\b/i.test(head) && /facet\s+normal/i.test(head);
		const isBinary = !looksAscii || (triangleCount > 0 && binaryLength <= data.byteLength);

		if (isBinary && triangleCount > 0 && binaryLength <= data.byteLength) {
			const positions = new Float32Array(triangleCount * 9);
			const normals = new Float32Array(triangleCount * 9);
			let offset = 84;
			for (let i = 0; i < triangleCount; i++) {
				const nx = view.getFloat32(offset, true);
				const ny = view.getFloat32(offset + 4, true);
				const nz = view.getFloat32(offset + 8, true);
				offset += 12;
				for (let vertex = 0; vertex < 3; vertex++) {
					const target = i * 9 + vertex * 3;
					positions[target] = view.getFloat32(offset, true);
					positions[target + 1] = view.getFloat32(offset + 4, true);
					positions[target + 2] = view.getFloat32(offset + 8, true);
					normals[target] = nx;
					normals[target + 1] = ny;
					normals[target + 2] = nz;
					offset += 12;
				}
				offset += 2;
			}
			return {
				name: name || 'stl',
				meshes: [{name: name || 'stl', positions, normals, uvs: null, indices: null, materialColor: null}]
			};
		}

		const text = TEXT_DECODER.decode(data);
		const positions = [];
		const normals = [];
		let currentNormal = [0, 0, 0];
		let vertices = [];
		let solidName = name || 'stl';
		for (const rawLine of text.replace(/\r\n?/g, '\n').split('\n')) {
			const line = rawLine.trim();
			const normalMatch = line.match(/^facet\s+normal\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/i);
			const vertexMatch = line.match(/^vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/i);
			const solidMatch = line.match(/^solid\s+(.+)$/i);
			if (solidMatch) {
				solidName = solidMatch[1].trim() || solidName;
			} else if (normalMatch) {
				currentNormal = [Number(normalMatch[1]), Number(normalMatch[2]), Number(normalMatch[3])];
			} else if (vertexMatch) {
				vertices.push(Number(vertexMatch[1]), Number(vertexMatch[2]), Number(vertexMatch[3]));
			} else if (/^endfacet/i.test(line)) {
				if (vertices.length >= 9) {
					for (let i = 0; i < 9; i += 3) {
						positions.push(vertices[i], vertices[i + 1], vertices[i + 2]);
						normals.push(currentNormal[0], currentNormal[1], currentNormal[2]);
					}
				}
				vertices = [];
			}
		}

		if (!positions.length) throw new Error('El archivo STL no contiene triángulos válidos');
		return {
			name: solidName,
			meshes: [{
				name: solidName,
				positions: new Float32Array(positions),
				normals: new Float32Array(normals),
				uvs: null,
				indices: null,
				materialColor: null
			}]
		};
	}

	function findPlyHeaderEnd(bytes) {
		const needle = [101, 110, 100, 95, 104, 101, 97, 100, 101, 114];
		for (let i = 0; i <= bytes.length - needle.length; i++) {
			let match = true;
			for (let j = 0; j < needle.length; j++) {
				if (bytes[i + j] !== needle[j]) {
					match = false;
					break;
				}
			}
			if (match) {
				let offset = i + needle.length;
				while (offset < bytes.length && (bytes[offset] === 13 || bytes[offset] === 32 || bytes[offset] === 9)) offset++;
				if (bytes[offset] === 10) offset++;
				return {headerLength: i, bodyOffset: offset};
			}
		}
		return null;
	}

	function plyTypeSize(type) {
		switch (type) {
			case 'char':
			case 'int8':
			case 'uchar':
			case 'uint8':
				return 1;
			case 'short':
			case 'int16':
			case 'ushort':
			case 'uint16':
				return 2;
			case 'int':
			case 'int32':
			case 'uint':
			case 'uint32':
			case 'float':
			case 'float32':
				return 4;
			case 'double':
			case 'float64':
			case 'int64':
			case 'uint64':
				return 8;
			default:
				throw new Error('Tipo PLY no compatible: ' + type);
		}
	}

	function readPlyNumber(view, offset, type, little) {
		switch (type) {
			case 'char':
			case 'int8':
				return view.getInt8(offset);
			case 'uchar':
			case 'uint8':
				return view.getUint8(offset);
			case 'short':
			case 'int16':
				return view.getInt16(offset, little);
			case 'ushort':
			case 'uint16':
				return view.getUint16(offset, little);
			case 'int':
			case 'int32':
				return view.getInt32(offset, little);
			case 'uint':
			case 'uint32':
				return view.getUint32(offset, little);
			case 'float':
			case 'float32':
				return view.getFloat32(offset, little);
			case 'double':
			case 'float64':
				return view.getFloat64(offset, little);
			case 'int64':
				return Number(view.getBigInt64(offset, little));
			case 'uint64':
				return Number(view.getBigUint64(offset, little));
			default:
				throw new Error('Tipo PLY no compatible: ' + type);
		}
	}

	function parsePLYBuffer(buffer, name) {
		const data = toArrayBuffer(buffer);
		const bytes = new Uint8Array(data);
		const headerEnd = findPlyHeaderEnd(bytes);
		if (!headerEnd) throw new Error('No se encontró la cabecera PLY');
		const header = TEXT_DECODER.decode(bytes.subarray(0, headerEnd.headerLength));
		const lines = header.replace(/\r\n?/g, '\n').split('\n');
		const elements = [];
		let format = null;
		let littleEndian = true;
		let current = null;

		for (const rawLine of lines) {
			const line = rawLine.trim();
			if (!line || line === 'ply' || line === 'end_header' || line.startsWith('comment') || line.startsWith('obj_info')) continue;
			const parts = line.split(/\s+/);
			if (parts[0] === 'format') {
				format = parts[1];
				littleEndian = format !== 'binary_big_endian';
			} else if (parts[0] === 'element') {
				current = {name: parts[1], count: parseInt(parts[2], 10) || 0, properties: []};
				elements.push(current);
			} else if (parts[0] === 'property' && current) {
				if (parts[1] === 'list') current.properties.push({list: true, countType: parts[2], itemType: parts[3], name: parts[4]});
				else current.properties.push({list: false, type: parts[1], name: parts[2]});
			}
		}

		if (!format) throw new Error('La cabecera PLY no indica el formato');
		const vertexElement = elements.find(element => element.name === 'vertex');
		const faceElement = elements.find(element => element.name === 'face');
		if (!vertexElement) throw new Error('El PLY no contiene vértices');

		const propertyType = (element, propertyName) => {
			const property = element.properties.find(item => item.name === propertyName);
			return property && !property.list ? property.type : null;
		};
		const colorNames = ['red', 'green', 'blue'].every(item => propertyType(vertexElement, item))
			? ['red', 'green', 'blue']
			: (['r', 'g', 'b'].every(item => propertyType(vertexElement, item)) ? ['r', 'g', 'b'] : null);
		const hasNormalProperties = ['nx', 'ny', 'nz'].every(item => propertyType(vertexElement, item));
		const hasUvProperties = (propertyType(vertexElement, 's') && propertyType(vertexElement, 't'))
			|| (propertyType(vertexElement, 'u') && propertyType(vertexElement, 'v'))
			|| (propertyType(vertexElement, 'texture_u') && propertyType(vertexElement, 'texture_v'));
		const positions = [];
		const normals = [];
		const uvs = [];
		const colors = [];
		const indices = [];
		let vertexCount = 0;

		const colorValue = (value, type) => {
			const number = Number(value) || 0;
			if (type === 'uchar' || type === 'uint8') return number / 255;
			if (type === 'ushort' || type === 'uint16') return number / 65535;
			return number > 1 ? number / 255 : number;
		};

		const pushVertex = row => {
			positions.push(Number(row.x) || 0, Number(row.y) || 0, Number(row.z) || 0);
			if (hasNormalProperties) normals.push(Number(row.nx) || 0, Number(row.ny) || 0, Number(row.nz) || 0);
			if (hasUvProperties) {
				const u = row.s !== undefined ? row.s : (row.u !== undefined ? row.u : row.texture_u);
				const v = row.t !== undefined ? row.t : (row.v !== undefined ? row.v : row.texture_v);
				uvs.push(Number(u) || 0, Number(v) || 0);
			}
			if (colorNames) {
				colors.push(
					colorValue(row[colorNames[0]], propertyType(vertexElement, colorNames[0])),
					colorValue(row[colorNames[1]], propertyType(vertexElement, colorNames[1])),
					colorValue(row[colorNames[2]], propertyType(vertexElement, colorNames[2])),
					row.alpha !== undefined ? colorValue(row.alpha, propertyType(vertexElement, 'alpha')) : 1
				);
			}
			vertexCount++;
		};

		const pushFace = values => {
			if (!values || values.length < 3) return;
			for (let i = 1; i + 1 < values.length; i++) indices.push(values[0], values[i], values[i + 1]);
		};

		if (format === 'ascii') {
			const body = TEXT_DECODER.decode(bytes.subarray(headerEnd.bodyOffset)).trim();
			const tokens = body ? body.split(/\s+/) : [];
			let tokenIndex = 0;
			const readToken = () => Number(tokens[tokenIndex++]);
			const readList = () => {
				const count = readToken();
				const values = [];
				for (let i = 0; i < count; i++) values.push(readToken());
				return values;
			};
			for (const element of elements) {
				for (let i = 0; i < element.count; i++) {
					const row = {};
					for (const property of element.properties) {
						row[property.name] = property.list ? readList() : readToken();
					}
					if (element === vertexElement) pushVertex(row);
					else if (element === faceElement) {
						const listProperty = element.properties.find(property => property.list);
						pushFace(listProperty ? row[listProperty.name] : null);
					}
				}
			}
		} else if (format === 'binary_little_endian' || format === 'binary_big_endian') {
			const view = new DataView(data);
			let offset = headerEnd.bodyOffset;
			const readValue = type => {
				const value = readPlyNumber(view, offset, type, littleEndian);
				offset += plyTypeSize(type);
				return value;
			};
			const readList = (countType, itemType) => {
				const count = readValue(countType);
				const values = [];
				for (let i = 0; i < count; i++) values.push(readValue(itemType));
				return values;
			};
			for (const element of elements) {
				for (let i = 0; i < element.count; i++) {
					const row = {};
					for (const property of element.properties) {
						row[property.name] = property.list ? readList(property.countType, property.itemType) : readValue(property.type);
					}
					if (element === vertexElement) pushVertex(row);
					else if (element === faceElement) {
						const listProperty = element.properties.find(property => property.list);
						pushFace(listProperty ? row[listProperty.name] : null);
					}
				}
			}
		} else {
			throw new Error('Formato PLY no compatible: ' + format);
		}

		if (!vertexCount) throw new Error('El PLY no contiene vértices válidos');
		if (!indices.length) throw new Error('El PLY no contiene caras');
		return {
			name: name || 'ply',
			meshes: [{
				name: name || 'ply',
				positions: new Float32Array(positions),
				normals: hasNormalProperties ? new Float32Array(normals) : null,
				uvs: hasUvProperties ? new Float32Array(uvs) : null,
				colors: colorNames ? new Float32Array(colors) : null,
				indices: toUint32(indices),
				materialColor: null
			}]
		};
	}

	function parseDAEText(text, name) {
		if (typeof DOMParser === 'undefined') throw new Error('Collada necesita el navegador de la app');
		const documentNode = new DOMParser().parseFromString(String(text || ''), 'application/xml');
		if (documentNode.getElementsByTagName('parsererror').length) throw new Error('El archivo Collada no es XML válido');
		const geometries = Array.from(documentNode.getElementsByTagName('geometry'));
		const meshes = [];

		const readSource = source => {
			const floatArray = source.getElementsByTagName('float_array')[0];
			if (!floatArray) return null;
			const accessor = source.getElementsByTagName('accessor')[0];
			return {
				values: (floatArray.textContent || '').trim().split(/\s+/).map(Number),
				stride: accessor ? parseInt(accessor.getAttribute('stride') || '1', 10) : 1,
				offset: accessor ? parseInt(accessor.getAttribute('offset') || '0', 10) : 0
			};
		};
		const sourceValue = (source, index, component) => {
			if (!source || index < 0) return 0;
			return Number(source.values[index * source.stride + source.offset + component]) || 0;
		};

		for (const geometry of geometries) {
			const meshElement = geometry.getElementsByTagName('mesh')[0];
			if (!meshElement) continue;
			const sources = new Map();
			for (const source of Array.from(meshElement.getElementsByTagName('source'))) {
				const id = source.getAttribute('id');
				if (!id) continue;
				const parsed = readSource(source);
				if (parsed) sources.set(id, parsed);
			}
			const verticesElement = meshElement.getElementsByTagName('vertices')[0];
			if (!verticesElement) continue;
			let positionSource = null;
			for (const input of Array.from(verticesElement.getElementsByTagName('input'))) {
				if (input.getAttribute('semantic') === 'POSITION') {
					positionSource = sources.get((input.getAttribute('source') || '').replace(/^#/, ''));
				}
			}
			if (!positionSource) continue;
			const geometryName = geometry.getAttribute('name') || geometry.getAttribute('id') || name || 'collada';
			const primitives = [
				...Array.from(meshElement.getElementsByTagName('triangles')),
				...Array.from(meshElement.getElementsByTagName('polylist')),
				...Array.from(meshElement.getElementsByTagName('polygons'))
			];

			primitives.forEach((primitive, primitiveIndex) => {
				const inputs = Array.from(primitive.getElementsByTagName('input'));
				let vertexOffset = 0;
				let normalOffset = -1;
				let uvOffset = -1;
				let normalSource = null;
				let uvSource = null;
				for (const input of inputs) {
					const semantic = input.getAttribute('semantic');
					const offset = parseInt(input.getAttribute('offset') || '0', 10);
					if (semantic === 'VERTEX') vertexOffset = offset;
					else if (semantic === 'NORMAL') {
						normalOffset = offset;
						normalSource = sources.get((input.getAttribute('source') || '').replace(/^#/, ''));
					} else if (semantic === 'TEXCOORD') {
						uvOffset = offset;
						uvSource = sources.get((input.getAttribute('source') || '').replace(/^#/, ''));
					}
				}
				const stride = Math.max(vertexOffset, normalOffset, uvOffset) + 1;
				const positions = [];
				const normals = [];
				const uvs = [];
				const indices = [];
				const vertexMap = new Map();
				let missingNormals = false;

				const addCorner = values => {
					const positionIndex = values[vertexOffset];
					if (!Number.isFinite(positionIndex) || positionIndex < 0) return -1;
					const normalIndex = normalOffset >= 0 && values[normalOffset] !== undefined ? values[normalOffset] : -1;
					const uvIndex = uvOffset >= 0 && values[uvOffset] !== undefined ? values[uvOffset] : -1;
					if (normalIndex < 0 || !normalSource) missingNormals = true;
					const key = positionIndex + '/' + normalIndex + '/' + uvIndex;
					let target = vertexMap.get(key);
					if (target === undefined) {
						target = positions.length / 3;
						vertexMap.set(key, target);
						positions.push(
							sourceValue(positionSource, positionIndex, 0),
							sourceValue(positionSource, positionIndex, 1),
							sourceValue(positionSource, positionIndex, 2)
						);
						if (normalSource && normalIndex >= 0) {
							normals.push(
								sourceValue(normalSource, normalIndex, 0),
								sourceValue(normalSource, normalIndex, 1),
								sourceValue(normalSource, normalIndex, 2)
							);
						} else {
							normals.push(0, 0, 0);
						}
						if (uvSource && uvIndex >= 0) uvs.push(sourceValue(uvSource, uvIndex, 0), sourceValue(uvSource, uvIndex, 1));
						else uvs.push(0, 0);
					}
					return target;
				};
				const addPolygon = values => {
					const face = [];
					for (let i = 0; i + stride - 1 < values.length; i += stride) {
						const target = addCorner(values.slice(i, i + stride));
						if (target >= 0) face.push(target);
					}
					for (let i = 1; i + 1 < face.length; i++) indices.push(face[0], face[i], face[i + 1]);
				};

				if (primitive.tagName === 'polygons') {
					for (const polygon of Array.from(primitive.getElementsByTagName('p'))) {
						addPolygon((polygon.textContent || '').trim().split(/\s+/).map(Number));
					}
				} else {
					const pElement = primitive.getElementsByTagName('p')[0];
					if (!pElement) return;
					const values = (pElement.textContent || '').trim().split(/\s+/).map(Number);
					const vcountElement = primitive.getElementsByTagName('vcount')[0];
					if (vcountElement) {
						const counts = (vcountElement.textContent || '').trim().split(/\s+/).map(Number);
						let cursor = 0;
						for (const count of counts) {
							addPolygon(values.slice(cursor, cursor + count * stride));
							cursor += count * stride;
						}
					} else {
						addPolygon(values);
					}
				}

				if (!positions.length || !indices.length) return;
				meshes.push({
					name: primitives.length > 1 ? geometryName + '_' + primitiveIndex : geometryName,
					positions: new Float32Array(positions),
					normals: missingNormals ? null : new Float32Array(normals),
					uvs: uvSource ? new Float32Array(uvs) : null,
					indices: toUint32(indices),
					materialColor: null
				});
			});
		}

		if (!meshes.length) throw new Error('El archivo Collada no contiene mallas compatibles');
		return {name: name || 'collada', meshes};
	}

	Object.assign(BB, {
		INPUT_EXTENSIONS,
		MODEL_PRIORITY,
		TEXT_DECODER,
		TEXT_ENCODER,
		fileExt,
		fileBase,
		formatBytes,
		formatNumber,
		clamp,
		safeFilename,
		sanitizeObjName,
		toArrayBuffer,
		toUint32,
		toUint8,
		emptyModel,
		resolveOBJIndex,
		parseOBJText,
		parseSTLBuffer,
		parsePLYBuffer,
		parseDAEText
	});
})(typeof globalThis !== 'undefined' ? globalThis : this);
