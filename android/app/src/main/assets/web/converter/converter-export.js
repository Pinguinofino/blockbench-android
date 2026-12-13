(function (root) {
	'use strict';
	const BB = root.BBModelConverter = root.BBModelConverter || {};

	function computeSmoothNormals(positions, indices) {
		const normals = new Float32Array(positions.length);
		for (let i = 0; i + 2 < indices.length; i += 3) {
			const a = indices[i] * 3;
			const b = indices[i + 1] * 3;
			const c = indices[i + 2] * 3;
			const abx = positions[b] - positions[a];
			const aby = positions[b + 1] - positions[a + 1];
			const abz = positions[b + 2] - positions[a + 2];
			const acx = positions[c] - positions[a];
			const acy = positions[c + 1] - positions[a + 1];
			const acz = positions[c + 2] - positions[a + 2];
			const nx = aby * acz - abz * acy;
			const ny = abz * acx - abx * acz;
			const nz = abx * acy - aby * acx;
			normals[a] += nx;
			normals[a + 1] += ny;
			normals[a + 2] += nz;
			normals[b] += nx;
			normals[b + 1] += ny;
			normals[b + 2] += nz;
			normals[c] += nx;
			normals[c + 1] += ny;
			normals[c + 2] += nz;
		}
		for (let i = 0; i < normals.length; i += 3) {
			const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
			if (length > 0) {
				normals[i] /= length;
				normals[i + 1] /= length;
				normals[i + 2] /= length;
			} else {
				normals[i] = 0;
				normals[i + 1] = 1;
				normals[i + 2] = 0;
			}
		}
		return normals;
	}

	function sanitizeIndices(indices, vertexCount) {
		const result = [];
		for (let i = 0; i + 2 < indices.length; i += 3) {
			const a = indices[i];
			const b = indices[i + 1];
			const c = indices[i + 2];
			if (a >= 0 && b >= 0 && c >= 0 && a < vertexCount && b < vertexCount && c < vertexCount) result.push(a, b, c);
		}
		return Uint32Array.from(result);
	}

	function prepareModel(model) {
		const meshes = [];
		for (const mesh of (model && model.meshes) || []) {
			if (!mesh || !mesh.positions || mesh.positions.length < 9) continue;
			const positions = mesh.positions instanceof Float32Array ? mesh.positions : Float32Array.from(mesh.positions);
			const vertexCount = Math.floor(positions.length / 3);
			let indices = mesh.indices
				? (mesh.indices instanceof Uint32Array ? mesh.indices : Uint32Array.from(mesh.indices))
				: null;
			if (!indices) {
				indices = new Uint32Array(vertexCount);
				for (let i = 0; i < vertexCount; i++) indices[i] = i;
			}
			indices = sanitizeIndices(indices, vertexCount);
			if (!indices.length) continue;
			let normals = mesh.normals && mesh.normals.length === positions.length
				? (mesh.normals instanceof Float32Array ? mesh.normals : Float32Array.from(mesh.normals))
				: null;
			if (!normals) normals = computeSmoothNormals(positions, indices);
			const uvs = mesh.uvs && mesh.uvs.length === vertexCount * 2
				? (mesh.uvs instanceof Float32Array ? mesh.uvs : Float32Array.from(mesh.uvs))
				: null;
			const colors = mesh.colors && mesh.colors.length === vertexCount * 4
				? (mesh.colors instanceof Float32Array ? mesh.colors : Float32Array.from(mesh.colors))
				: null;
			meshes.push({
				name: mesh.name || 'mesh',
				positions,
				normals,
				uvs,
				colors,
				indices,
				materialColor: mesh.materialColor || null
			});
		}
		if (!meshes.length) throw new Error('El modelo no contiene mallas triangulares válidas');
		return {name: (model && model.name) || 'modelo', meshes};
	}

	async function parseModelFile(file, files) {
		const extension = BB.fileExt(file.name);
		if (extension === 'glb' || extension === 'gltf') return BB.parseGLTFFile(file, files);
		const data = await file.arrayBuffer();
		if (extension === 'obj') return BB.parseOBJText(BB.TEXT_DECODER.decode(data), BB.fileBase(file.name));
		if (extension === 'stl') return BB.parseSTLBuffer(data, BB.fileBase(file.name));
		if (extension === 'ply') return BB.parsePLYBuffer(data, BB.fileBase(file.name));
		if (extension === 'dae') return BB.parseDAEText(BB.TEXT_DECODER.decode(data), BB.fileBase(file.name));
		throw new Error('Formato no compatible: .' + extension);
	}

	function exportOBJ(model) {
		const lines = ['# Convertido con Blockbench Android'];
		let positionOffset = 0;
		let normalOffset = 0;
		let uvOffset = 0;
		for (const mesh of model.meshes) {
			lines.push('o ' + BB.sanitizeObjName(mesh.name));
			for (let i = 0; i < mesh.positions.length; i += 3) {
				lines.push('v ' + BB.formatNumber(mesh.positions[i]) + ' ' + BB.formatNumber(mesh.positions[i + 1]) + ' ' + BB.formatNumber(mesh.positions[i + 2]));
			}
			if (mesh.uvs) {
				for (let i = 0; i < mesh.uvs.length; i += 2) {
					lines.push('vt ' + BB.formatNumber(mesh.uvs[i]) + ' ' + BB.formatNumber(mesh.uvs[i + 1]));
				}
			}
			if (mesh.normals) {
				for (let i = 0; i < mesh.normals.length; i += 3) {
					lines.push('vn ' + BB.formatNumber(mesh.normals[i]) + ' ' + BB.formatNumber(mesh.normals[i + 1]) + ' ' + BB.formatNumber(mesh.normals[i + 2]));
				}
			}
			for (let i = 0; i < mesh.indices.length; i += 3) {
				const face = [];
				for (let j = 0; j < 3; j++) {
					const index = mesh.indices[i + j];
					const vertex = positionOffset + index + 1;
					if (mesh.uvs && mesh.normals) face.push(vertex + '/' + (uvOffset + index + 1) + '/' + (normalOffset + index + 1));
					else if (mesh.normals) face.push(vertex + '//' + (normalOffset + index + 1));
					else if (mesh.uvs) face.push(vertex + '/' + (uvOffset + index + 1));
					else face.push(String(vertex));
				}
				lines.push('f ' + face.join(' '));
			}
			positionOffset += mesh.positions.length / 3;
			if (mesh.uvs) uvOffset += mesh.uvs.length / 2;
			if (mesh.normals) normalOffset += mesh.normals.length / 3;
		}
		return lines.join('\n') + '\n';
	}

	function forEachTriangle(model, callback) {
		for (const mesh of model.meshes) {
			for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
				callback(mesh, mesh.indices[i], mesh.indices[i + 1], mesh.indices[i + 2]);
			}
		}
	}

	function faceNormal(mesh, a, b, c) {
		const ax = mesh.positions[a * 3];
		const ay = mesh.positions[a * 3 + 1];
		const az = mesh.positions[a * 3 + 2];
		const abx = mesh.positions[b * 3] - ax;
		const aby = mesh.positions[b * 3 + 1] - ay;
		const abz = mesh.positions[b * 3 + 2] - az;
		const acx = mesh.positions[c * 3] - ax;
		const acy = mesh.positions[c * 3 + 1] - ay;
		const acz = mesh.positions[c * 3 + 2] - az;
		let nx = aby * acz - abz * acy;
		let ny = abz * acx - abx * acz;
		let nz = abx * acy - aby * acx;
		const length = Math.hypot(nx, ny, nz);
		if (length > 0) {
			nx /= length;
			ny /= length;
			nz /= length;
		}
		return [nx, ny, nz];
	}

	function countTriangles(model) {
		let count = 0;
		for (const mesh of model.meshes) count += Math.floor(mesh.indices.length / 3);
		return count;
	}

	function exportSTL(model, ascii) {
		const triangleCount = countTriangles(model);
		if (ascii) {
			const lines = ['solid converted'];
			forEachTriangle(model, (mesh, a, b, c) => {
				const normal = faceNormal(mesh, a, b, c);
				lines.push('  facet normal ' + BB.formatNumber(normal[0]) + ' ' + BB.formatNumber(normal[1]) + ' ' + BB.formatNumber(normal[2]));
				lines.push('    outer loop');
				for (const index of [a, b, c]) {
					lines.push('      vertex ' + BB.formatNumber(mesh.positions[index * 3]) + ' ' + BB.formatNumber(mesh.positions[index * 3 + 1]) + ' ' + BB.formatNumber(mesh.positions[index * 3 + 2]));
				}
				lines.push('    endloop');
				lines.push('  endfacet');
			});
			lines.push('endsolid converted');
			return lines.join('\n') + '\n';
		}
		const buffer = new ArrayBuffer(84 + triangleCount * 50);
		const bytes = new Uint8Array(buffer);
		bytes.set(BB.TEXT_ENCODER.encode('Blockbench Android converter').subarray(0, 80), 0);
		const view = new DataView(buffer);
		view.setUint32(80, triangleCount, true);
		let offset = 84;
		forEachTriangle(model, (mesh, a, b, c) => {
			const normal = faceNormal(mesh, a, b, c);
			view.setFloat32(offset, normal[0], true);
			view.setFloat32(offset + 4, normal[1], true);
			view.setFloat32(offset + 8, normal[2], true);
			offset += 12;
			for (const index of [a, b, c]) {
				view.setFloat32(offset, mesh.positions[index * 3], true);
				view.setFloat32(offset + 4, mesh.positions[index * 3 + 1], true);
				view.setFloat32(offset + 8, mesh.positions[index * 3 + 2], true);
				offset += 12;
			}
			view.setUint16(offset, 0, true);
			offset += 2;
		});
		return new Uint8Array(buffer);
	}

	function exportPLY(model, keepColors) {
		const positions = [];
		const normals = [];
		const uvs = [];
		const colors = [];
		const faces = [];
		let base = 0;
		const useColors = keepColors && model.meshes.some(mesh => mesh.colors || mesh.materialColor);
		const useUvs = model.meshes.some(mesh => mesh.uvs);
		for (const mesh of model.meshes) {
			const vertexCount = mesh.positions.length / 3;
			for (let i = 0; i < mesh.positions.length; i += 3) {
				positions.push(mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]);
				normals.push(mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]);
			}
			if (useUvs) {
				if (mesh.uvs) {
					for (let i = 0; i < mesh.uvs.length; i++) uvs.push(mesh.uvs[i]);
				} else {
					for (let i = 0; i < vertexCount; i++) uvs.push(0, 0);
				}
			}
			if (useColors) {
				for (let i = 0; i < vertexCount; i++) {
					if (mesh.colors) {
						colors.push(
							BB.clamp(mesh.colors[i * 4], 0, 1),
							BB.clamp(mesh.colors[i * 4 + 1], 0, 1),
							BB.clamp(mesh.colors[i * 4 + 2], 0, 1),
							BB.clamp(mesh.colors[i * 4 + 3], 0, 1)
						);
					} else if (mesh.materialColor) {
						colors.push(
							BB.clamp(mesh.materialColor[0], 0, 1),
							BB.clamp(mesh.materialColor[1], 0, 1),
							BB.clamp(mesh.materialColor[2], 0, 1),
							BB.clamp(mesh.materialColor[3] === undefined ? 1 : mesh.materialColor[3], 0, 1)
						);
					} else {
						colors.push(1, 1, 1, 1);
					}
				}
			}
			for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
				faces.push([base + mesh.indices[i], base + mesh.indices[i + 1], base + mesh.indices[i + 2]]);
			}
			base += vertexCount;
		}
		const vertexCount = positions.length / 3;
		let header = 'ply\nformat ascii 1.0\ncomment Convertido con Blockbench Android\n';
		header += 'element vertex ' + vertexCount + '\nproperty float x\nproperty float y\nproperty float z\n';
		header += 'property float nx\nproperty float ny\nproperty float nz\n';
		if (useUvs) header += 'property float s\nproperty float t\n';
		if (useColors) header += 'property uchar red\nproperty uchar green\nproperty uchar blue\nproperty uchar alpha\n';
		header += 'element face ' + faces.length + '\nproperty list uchar int vertex_indices\nend_header\n';
		const lines = [header.trimEnd()];
		const colorByte = value => String(Math.round(BB.clamp(value, 0, 1) * 255));
		for (let i = 0; i < vertexCount; i++) {
			const row = [
				BB.formatNumber(positions[i * 3]),
				BB.formatNumber(positions[i * 3 + 1]),
				BB.formatNumber(positions[i * 3 + 2]),
				BB.formatNumber(normals[i * 3]),
				BB.formatNumber(normals[i * 3 + 1]),
				BB.formatNumber(normals[i * 3 + 2])
			];
			if (useUvs) row.push(BB.formatNumber(uvs[i * 2]), BB.formatNumber(uvs[i * 2 + 1]));
			if (useColors) row.push(colorByte(colors[i * 4]), colorByte(colors[i * 4 + 1]), colorByte(colors[i * 4 + 2]), colorByte(colors[i * 4 + 3]));
			lines.push(row.join(' '));
		}
		for (const face of faces) lines.push('3 ' + face.join(' '));
		return lines.join('\n') + '\n';
	}

	function concatParts(parts, length) {
		const result = new Uint8Array(length);
		let offset = 0;
		for (const part of parts) {
			result.set(part, offset);
			offset += part.byteLength;
		}
		return result;
	}

	function base64FromBytes(bytes) {
		let binary = '';
		const chunk = 0x8000;
		for (let i = 0; i < bytes.length; i += chunk) {
			binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
		}
		return btoa(binary);
	}

	function exportGLTF(model, binary, keepColors) {
		const gltf = {
			asset: {version: '2.0', generator: 'Blockbench Android Converter'},
			scene: 0,
			scenes: [{nodes: []}],
			nodes: [],
			meshes: [],
			materials: [],
			accessors: [],
			bufferViews: []
		};
		const parts = [];
		let byteLength = 0;
		const append = bytes => {
			const padding = (4 - (byteLength % 4)) % 4;
			if (padding) {
				parts.push(new Uint8Array(padding));
				byteLength += padding;
			}
			const offset = byteLength;
			parts.push(bytes);
			byteLength += bytes.byteLength;
			return offset;
		};
		const addBufferView = (bytes, target) => {
			const offset = append(bytes);
			const bufferView = {buffer: 0, byteOffset: offset, byteLength: bytes.byteLength};
			if (target) bufferView.target = target;
			gltf.bufferViews.push(bufferView);
			return gltf.bufferViews.length - 1;
		};
		const addAccessor = (bytes, componentType, type, count, target, extra) => {
			const bufferView = addBufferView(bytes, target);
			const accessor = {bufferView, componentType, count, type};
			if (extra) Object.assign(accessor, extra);
			gltf.accessors.push(accessor);
			return gltf.accessors.length - 1;
		};
		const materialMap = new Map();
		const getMaterial = mesh => {
			const color = mesh.materialColor || [1, 1, 1, 1];
			const key = color.join(',');
			if (materialMap.has(key)) return materialMap.get(key);
			gltf.materials.push({
				name: (mesh.name || 'material') + '_material',
				pbrMetallicRoughness: {
					baseColorFactor: [color[0], color[1], color[2], color[3] === undefined ? 1 : color[3]],
					metallicFactor: 0,
					roughnessFactor: 1
				}
			});
			const index = gltf.materials.length - 1;
			materialMap.set(key, index);
			return index;
		};

		for (const mesh of model.meshes) {
			const vertexCount = mesh.positions.length / 3;
			const minimum = [Infinity, Infinity, Infinity];
			const maximum = [-Infinity, -Infinity, -Infinity];
			for (let i = 0; i < mesh.positions.length; i += 3) {
				for (let axis = 0; axis < 3; axis++) {
					const value = mesh.positions[i + axis];
					if (value < minimum[axis]) minimum[axis] = value;
					if (value > maximum[axis]) maximum[axis] = value;
				}
			}
			const attributes = {
				POSITION: addAccessor(BB.toUint8(mesh.positions), 5126, 'VEC3', vertexCount, 34962, {min: minimum, max: maximum})
			};
			if (mesh.normals) attributes.NORMAL = addAccessor(BB.toUint8(mesh.normals), 5126, 'VEC3', vertexCount, 34962);
			if (mesh.uvs) attributes.TEXCOORD_0 = addAccessor(BB.toUint8(mesh.uvs), 5126, 'VEC2', vertexCount, 34962);
			if (keepColors && mesh.colors) attributes.COLOR_0 = addAccessor(BB.toUint8(mesh.colors), 5126, 'VEC4', vertexCount, 34962);
			let maxIndex = 0;
			for (let i = 0; i < mesh.indices.length; i++) {
				if (mesh.indices[i] > maxIndex) maxIndex = mesh.indices[i];
			}
			const useUint16 = maxIndex <= 65535;
			const indexArray = useUint16
				? (mesh.indices instanceof Uint16Array ? mesh.indices : Uint16Array.from(mesh.indices))
				: (mesh.indices instanceof Uint32Array ? mesh.indices : Uint32Array.from(mesh.indices));
			const indices = addAccessor(BB.toUint8(indexArray), useUint16 ? 5123 : 5125, 'SCALAR', indexArray.length, 34963);
			const meshIndex = gltf.meshes.length;
			gltf.meshes.push({
				name: mesh.name || ('mesh_' + meshIndex),
				primitives: [{attributes, indices, mode: 4, material: getMaterial(mesh)}]
			});
			const nodeIndex = gltf.nodes.length;
			gltf.nodes.push({name: mesh.name || ('mesh_' + nodeIndex), mesh: meshIndex});
			gltf.scenes[0].nodes.push(nodeIndex);
		}

		const bin = concatParts(parts, byteLength);
		gltf.buffers = [{byteLength: bin.byteLength}];
		if (binary) {
			const jsonBytes = BB.TEXT_ENCODER.encode(JSON.stringify(gltf));
			const jsonPadding = (4 - (jsonBytes.length % 4)) % 4;
			const jsonChunk = new Uint8Array(jsonBytes.length + jsonPadding);
			jsonChunk.set(jsonBytes);
			for (let i = jsonBytes.length; i < jsonChunk.length; i++) jsonChunk[i] = 0x20;
			const binPadding = (4 - (bin.byteLength % 4)) % 4;
			const binChunk = new Uint8Array(bin.byteLength + binPadding);
			binChunk.set(bin);
			const totalLength = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
			const output = new Uint8Array(totalLength);
			const view = new DataView(output.buffer);
			view.setUint32(0, 0x46546C67, true);
			view.setUint32(4, 2, true);
			view.setUint32(8, totalLength, true);
			let offset = 12;
			view.setUint32(offset, jsonChunk.length, true);
			view.setUint32(offset + 4, 0x4E4F534A, true);
			offset += 8;
			output.set(jsonChunk, offset);
			offset += jsonChunk.length;
			view.setUint32(offset, binChunk.length, true);
			view.setUint32(offset + 4, 0x004E4942, true);
			offset += 8;
			output.set(binChunk, offset);
			return output;
		}
		gltf.buffers[0].uri = 'data:application/octet-stream;base64,' + base64FromBytes(bin);
		return JSON.stringify(gltf);
	}

	function escapeXml(value) {
		return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
	}

	function exportDAE(model) {
		const positions = [];
		const normals = [];
		const uvs = [];
		const indices = [];
		let base = 0;
		const useUvs = model.meshes.some(mesh => mesh.uvs);
		for (const mesh of model.meshes) {
			for (let i = 0; i < mesh.positions.length; i++) positions.push(mesh.positions[i]);
			for (let i = 0; i < mesh.normals.length; i++) normals.push(mesh.normals[i]);
			if (useUvs) {
				if (mesh.uvs) {
					for (let i = 0; i < mesh.uvs.length; i++) uvs.push(mesh.uvs[i]);
				} else {
					for (let i = 0; i < mesh.positions.length / 3; i++) uvs.push(0, 0);
				}
			}
			for (let i = 0; i < mesh.indices.length; i++) indices.push(base + mesh.indices[i]);
			base += mesh.positions.length / 3;
		}
		const vertexCount = positions.length / 3;
		const triangleCount = indices.length / 3;
		const now = new Date().toISOString();
		const uvSource = useUvs
			? '<source id="uvs-source"><float_array id="uvs-array" count="' + uvs.length + '">' + uvs.map(BB.formatNumber).join(' ') + '</float_array><technique_common><accessor source="#uvs-array" count="' + vertexCount + '" stride="2"><param name="S" type="float"/><param name="T" type="float"/></accessor></technique_common></source>'
			: '';
		const uvInput = useUvs ? '<input semantic="TEXCOORD" source="#uvs-source" offset="2" set="0"/>' : '';
		const pValues = [];
		for (let i = 0; i < indices.length; i += 3) {
			for (let j = 0; j < 3; j++) {
				const index = indices[i + j];
				pValues.push(index, index);
				if (useUvs) pValues.push(index);
			}
		}
		return '<?xml version="1.0" encoding="utf-8"?>\n'
			+ '<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">\n'
			+ '<asset><contributor><authoring_tool>Blockbench Android Converter</authoring_tool></contributor><created>' + now + '</created><modified>' + now + '</modified><unit meter="1"/><up_axis>Y_UP</up_axis></asset>\n'
			+ '<library_geometries><geometry id="geometry0" name="' + escapeXml(model.name || 'modelo') + '"><mesh>\n'
			+ '<source id="positions-source"><float_array id="positions-array" count="' + positions.length + '">' + positions.map(BB.formatNumber).join(' ') + '</float_array><technique_common><accessor source="#positions-array" count="' + vertexCount + '" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>\n'
			+ '<source id="normals-source"><float_array id="normals-array" count="' + normals.length + '">' + normals.map(BB.formatNumber).join(' ') + '</float_array><technique_common><accessor source="#normals-array" count="' + vertexCount + '" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>\n'
			+ uvSource + '\n'
			+ '<vertices id="vertices"><input semantic="POSITION" source="#positions-source"/></vertices>\n'
			+ '<triangles count="' + triangleCount + '"><input semantic="VERTEX" source="#vertices" offset="0"/><input semantic="NORMAL" source="#normals-source" offset="1"/>' + uvInput + '<p>' + pValues.join(' ') + '</p></triangles>\n'
			+ '</mesh></geometry></library_geometries>\n'
			+ '<library_visual_scenes><visual_scene id="scene"><node id="node0"><instance_geometry url="#geometry0"/></node></visual_scene></library_visual_scenes>\n'
			+ '<scene><instance_visual_scene url="#scene"/></scene>\n'
			+ '</COLLADA>\n';
	}

	function serializeModel(model, format, options) {
		const prepared = prepareModel(model);
		const settings = options || {};
		if (format === 'glb') return {data: exportGLTF(prepared, true, settings.keepColors !== false), ext: 'glb', mime: 'model/gltf-binary'};
		if (format === 'gltf') return {data: exportGLTF(prepared, false, settings.keepColors !== false), ext: 'gltf', mime: 'model/gltf+json'};
		if (format === 'obj') return {data: exportOBJ(prepared), ext: 'obj', mime: 'text/plain'};
		if (format === 'stl') return {data: exportSTL(prepared, !!settings.stlAscii), ext: 'stl', mime: 'model/stl'};
		if (format === 'ply') return {data: exportPLY(prepared, settings.keepColors !== false), ext: 'ply', mime: 'text/plain'};
		if (format === 'dae') return {data: exportDAE(prepared), ext: 'dae', mime: 'model/vnd.collada+xml'};
		throw new Error('Formato de salida no compatible: ' + format);
	}

	Object.assign(BB, {
		computeSmoothNormals,
		sanitizeIndices,
		prepareModel,
		parseModelFile,
		exportOBJ,
		exportSTL,
		exportPLY,
		exportGLTF,
		exportDAE,
		serializeModel
	});
})(typeof globalThis !== 'undefined' ? globalThis : this);
