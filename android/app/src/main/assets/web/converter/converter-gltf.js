(function (root) {
	'use strict';
	const BB = root.BBModelConverter = root.BBModelConverter || {};
	const COMPONENT_TYPES = {
		5120: {size: 1, read: (view, offset) => view.getInt8(offset), max: 127},
		5121: {size: 1, read: (view, offset) => view.getUint8(offset), max: 255},
		5122: {size: 2, read: (view, offset) => view.getInt16(offset, true), max: 32767},
		5123: {size: 2, read: (view, offset) => view.getUint16(offset, true), max: 65535},
		5125: {size: 4, read: (view, offset) => view.getUint32(offset, true), max: 4294967295},
		5126: {size: 4, read: (view, offset) => view.getFloat32(offset, true), max: 0}
	};
	const TYPE_COMPONENTS = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16};

	function readComponent(view, offset, componentType, normalized) {
		const component = COMPONENT_TYPES[componentType];
		if (!component) return 0;
		let value = component.read(view, offset);
		if (normalized && component.max) value = BB.clamp(value / component.max, -1, 1);
		return value;
	}

	function getAccessorFloats(gltf, buffers, index) {
		const accessor = gltf.accessors && gltf.accessors[index];
		if (!accessor) return null;
		const component = COMPONENT_TYPES[accessor.componentType];
		const components = TYPE_COMPONENTS[accessor.type];
		if (!component || !components) return null;
		const count = accessor.count || 0;
		const out = new Float32Array(count * components);
		if (accessor.bufferView === undefined) return {array: out, components, count};
		const bufferView = gltf.bufferViews[accessor.bufferView];
		const buffer = buffers[bufferView.buffer];
		if (!buffer) return null;
		const view = new DataView(buffer);
		const base = (bufferView.byteOffset || 0) + (accessor.byteOffset || 0);
		const stride = bufferView.byteStride || components * component.size;
		for (let i = 0; i < count; i++) {
			for (let c = 0; c < components; c++) {
				out[i * components + c] = readComponent(
					view,
					base + i * stride + c * component.size,
					accessor.componentType,
					accessor.normalized
				);
			}
		}
		return {array: out, components, count};
	}

	function getAccessorIndices(gltf, buffers, index) {
		const accessor = gltf.accessors && gltf.accessors[index];
		if (!accessor) return null;
		const component = COMPONENT_TYPES[accessor.componentType];
		if (!component) return null;
		const count = accessor.count || 0;
		const out = new Uint32Array(count);
		if (accessor.bufferView === undefined) return out;
		const bufferView = gltf.bufferViews[accessor.bufferView];
		const buffer = buffers[bufferView.buffer];
		if (!buffer) return null;
		const view = new DataView(buffer);
		const base = (bufferView.byteOffset || 0) + (accessor.byteOffset || 0);
		const stride = bufferView.byteStride || component.size;
		for (let i = 0; i < count; i++) out[i] = component.read(view, base + i * stride);
		return out;
	}

	function dataUriToArrayBuffer(uri) {
		const comma = uri.indexOf(',');
		if (comma < 0) return new ArrayBuffer(0);
		const meta = uri.slice(5, comma);
		const data = uri.slice(comma + 1);
		if (/;base64/i.test(meta)) {
			const binary = atob(data);
			const bytes = new Uint8Array(binary.length);
			for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
			return bytes.buffer;
		}
		return BB.TEXT_ENCODER.encode(decodeURIComponent(data)).buffer;
	}

	function findResourceFile(files, uri) {
		const decoded = decodeURIComponent(String(uri || '').split('?')[0]).replace(/\\/g, '/').replace(/^\.\//, '');
		const base = decoded.split('/').pop();
		for (const file of files || []) {
			const relative = String(file.webkitRelativePath || '').replace(/\\/g, '/');
			if (file.name === decoded || file.name === base || relative === decoded || relative.endsWith('/' + decoded)) {
				return file;
			}
		}
		return null;
	}

	async function loadGLTFBuffers(gltf, binChunk, files) {
		const buffers = [];
		for (let i = 0; i < (gltf.buffers || []).length; i++) {
			const buffer = gltf.buffers[i];
			if (buffer.uri) {
				if (buffer.uri.startsWith('data:')) {
					buffers.push(dataUriToArrayBuffer(buffer.uri));
				} else {
					const file = findResourceFile(files, buffer.uri);
					if (!file) throw new Error('Falta el recurso "' + decodeURIComponent(buffer.uri) + '". Añádelo junto al modelo.');
					buffers.push(await file.arrayBuffer());
				}
			} else if (i === 0 && binChunk) {
				buffers.push(binChunk);
			} else {
				buffers.push(new ArrayBuffer(0));
			}
		}
		return buffers;
	}

	function mat4Identity() {
		const result = new Float32Array(16);
		result[0] = 1;
		result[5] = 1;
		result[10] = 1;
		result[15] = 1;
		return result;
	}

	function mat4Multiply(a, b) {
		const result = new Float32Array(16);
		for (let column = 0; column < 4; column++) {
			for (let row = 0; row < 4; row++) {
				result[column * 4 + row] =
					a[row] * b[column * 4] +
					a[4 + row] * b[column * 4 + 1] +
					a[8 + row] * b[column * 4 + 2] +
					a[12 + row] * b[column * 4 + 3];
			}
		}
		return result;
	}

	function mat4FromTRS(translation, rotation, scale) {
		const t = translation || [0, 0, 0];
		const r = rotation || [0, 0, 0, 1];
		const s = scale || [1, 1, 1];
		const x = r[0];
		const y = r[1];
		const z = r[2];
		const w = r[3];
		const x2 = x + x;
		const y2 = y + y;
		const z2 = z + z;
		const xx = x * x2;
		const xy = x * y2;
		const xz = x * z2;
		const yy = y * y2;
		const yz = y * z2;
		const zz = z * z2;
		const wx = w * x2;
		const wy = w * y2;
		const wz = w * z2;
		const result = new Float32Array(16);
		result[0] = (1 - (yy + zz)) * s[0];
		result[1] = (xy + wz) * s[0];
		result[2] = (xz - wy) * s[0];
		result[4] = (xy - wz) * s[1];
		result[5] = (1 - (xx + zz)) * s[1];
		result[6] = (yz + wx) * s[1];
		result[8] = (xz + wy) * s[2];
		result[9] = (yz - wx) * s[2];
		result[10] = (1 - (xx + yy)) * s[2];
		result[12] = t[0];
		result[13] = t[1];
		result[14] = t[2];
		result[15] = 1;
		return result;
	}

	function transformPositions(positions, matrix) {
		for (let i = 0; i < positions.length; i += 3) {
			const x = positions[i];
			const y = positions[i + 1];
			const z = positions[i + 2];
			positions[i] = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
			positions[i + 1] = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
			positions[i + 2] = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
		}
	}

	function transformNormals(normals, matrix) {
		for (let i = 0; i < normals.length; i += 3) {
			const x = normals[i];
			const y = normals[i + 1];
			const z = normals[i + 2];
			let nx = matrix[0] * x + matrix[4] * y + matrix[8] * z;
			let ny = matrix[1] * x + matrix[5] * y + matrix[9] * z;
			let nz = matrix[2] * x + matrix[6] * y + matrix[10] * z;
			const length = Math.hypot(nx, ny, nz);
			if (length > 0) {
				nx /= length;
				ny /= length;
				nz /= length;
			}
			normals[i] = nx;
			normals[i + 1] = ny;
			normals[i + 2] = nz;
		}
	}

	function expandGLTFIndices(indices, count, mode) {
		if (mode === 4) {
			if (indices) return indices;
			const result = new Uint32Array(count);
			for (let i = 0; i < count; i++) result[i] = i;
			return result;
		}
		const sourceCount = indices ? indices.length : count;
		const source = i => indices ? indices[i] : i;
		const result = [];
		if (mode === 5) {
			for (let i = 0; i + 2 < sourceCount; i++) {
				if (i % 2 === 0) result.push(source(i), source(i + 1), source(i + 2));
				else result.push(source(i + 1), source(i), source(i + 2));
			}
		} else if (mode === 6) {
			for (let i = 1; i + 1 < sourceCount; i++) result.push(source(0), source(i), source(i + 1));
		}
		return Uint32Array.from(result);
	}

	function gltfMaterialColor(gltf, index) {
		const material = gltf.materials && gltf.materials[index];
		const color = material && material.pbrMetallicRoughness && material.pbrMetallicRoughness.baseColorFactor;
		if (!color || color.length < 3) return null;
		return [color[0], color[1], color[2], color.length > 3 ? color[3] : 1];
	}

	async function parseGLTFFile(file, files) {
		const extension = BB.fileExt(file.name);
		const data = await file.arrayBuffer();
		let gltf = null;
		let binChunk = null;
		if (extension === 'glb') {
			const view = new DataView(data);
			if (view.getUint32(0, true) !== 0x46546C67) throw new Error('El archivo GLB no es válido');
			const version = view.getUint32(4, true);
			if (version !== 2) throw new Error('Solo se admite glTF 2.0');
			const totalLength = view.getUint32(8, true);
			if (totalLength > data.byteLength) throw new Error('El archivo GLB está incompleto');
			let offset = 12;
			while (offset + 8 <= totalLength) {
				const chunkLength = view.getUint32(offset, true);
				const chunkType = view.getUint32(offset + 4, true);
				const start = offset + 8;
				if (chunkType === 0x4E4F534A) {
					const jsonText = BB.TEXT_DECODER.decode(new Uint8Array(data, start, chunkLength)).replace(/\u0000+$/, '').replace(/^\uFEFF/, '');
					gltf = JSON.parse(jsonText);
				} else if (chunkType === 0x004E4942) {
					binChunk = data.slice(start, start + chunkLength);
				}
				offset = start + chunkLength;
			}
		} else {
			const jsonText = String(await file.text()).replace(/^\uFEFF/, '');
			gltf = JSON.parse(jsonText);
		}
		if (!gltf) throw new Error('No se pudo leer el glTF');
		if (gltf.asset && gltf.asset.version && !String(gltf.asset.version).startsWith('2')) {
			throw new Error('Solo se admite glTF 2.0');
		}
		const required = gltf.extensionsRequired || [];
		if (required.includes('KHR_draco_mesh_compression')) {
			throw new Error('El glTF usa compresión Draco; expórtalo sin comprimir para convertirlo.');
		}
		if (required.includes('EXT_meshopt_compression')) {
			throw new Error('El glTF usa compresión Meshopt; expórtalo sin comprimir para convertirlo.');
		}

		const buffers = await loadGLTFBuffers(gltf, binChunk, files);
		const model = BB.emptyModel(BB.fileBase(file.name));
		const nodes = gltf.nodes || [];
		const scene = gltf.scenes && gltf.scenes[gltf.scene === undefined ? 0 : gltf.scene];
		let roots = scene && scene.nodes && scene.nodes.length ? scene.nodes : null;
		if (!roots) {
			const children = new Set();
			for (const node of nodes) {
				for (const child of node.children || []) children.add(child);
			}
			roots = nodes.map((node, index) => index).filter(index => !children.has(index));
		}
		const visited = new Set();

		const addMesh = (node, meshIndex, worldMatrix) => {
			const meshDefinition = gltf.meshes && gltf.meshes[meshIndex];
			if (!meshDefinition) return;
			(meshDefinition.primitives || []).forEach((primitive, primitiveIndex) => {
				const mode = primitive.mode === undefined ? 4 : primitive.mode;
				if (mode !== 4 && mode !== 5 && mode !== 6) return;
				const positionAccessor = getAccessorFloats(gltf, buffers, primitive.attributes && primitive.attributes.POSITION);
				if (!positionAccessor || positionAccessor.components !== 3) return;
				const normalAccessor = primitive.attributes && primitive.attributes.NORMAL !== undefined
					? getAccessorFloats(gltf, buffers, primitive.attributes.NORMAL)
					: null;
				const uvAccessor = primitive.attributes && primitive.attributes.TEXCOORD_0 !== undefined
					? getAccessorFloats(gltf, buffers, primitive.attributes.TEXCOORD_0)
					: null;
				const colorAccessor = primitive.attributes && primitive.attributes.COLOR_0 !== undefined
					? getAccessorFloats(gltf, buffers, primitive.attributes.COLOR_0)
					: null;
				const positions = new Float32Array(positionAccessor.array);
				const normals = normalAccessor && normalAccessor.components === 3 ? new Float32Array(normalAccessor.array) : null;
				const uvs = uvAccessor && uvAccessor.components === 2 ? new Float32Array(uvAccessor.array) : null;
				const indices = expandGLTFIndices(
					primitive.indices !== undefined ? getAccessorIndices(gltf, buffers, primitive.indices) : null,
					positionAccessor.count,
					mode
				);
				let colors = null;
				if (colorAccessor && (colorAccessor.components === 3 || colorAccessor.components === 4)) {
					colors = new Float32Array(positionAccessor.count * 4);
					for (let i = 0; i < positionAccessor.count; i++) {
						colors[i * 4] = colorAccessor.array[i * colorAccessor.components];
						colors[i * 4 + 1] = colorAccessor.array[i * colorAccessor.components + 1];
						colors[i * 4 + 2] = colorAccessor.array[i * colorAccessor.components + 2];
						colors[i * 4 + 3] = colorAccessor.components === 4 ? colorAccessor.array[i * colorAccessor.components + 3] : 1;
					}
				}
				transformPositions(positions, worldMatrix);
				if (normals) transformNormals(normals, worldMatrix);
				const baseName = node.name || meshDefinition.name || ('mesh_' + meshIndex);
				model.meshes.push({
					name: (meshDefinition.primitives || []).length > 1 ? baseName + '_' + primitiveIndex : baseName,
					positions,
					normals,
					uvs,
					colors,
					indices: indices && indices.length ? indices : null,
					materialColor: gltfMaterialColor(gltf, primitive.material)
				});
			});
		};

		const visit = (index, parentMatrix) => {
			if (visited.has(index)) return;
			visited.add(index);
			const node = nodes[index];
			if (!node) return;
			const localMatrix = node.matrix ? new Float32Array(node.matrix) : mat4FromTRS(node.translation, node.rotation, node.scale);
			const worldMatrix = mat4Multiply(parentMatrix, localMatrix);
			if (node.mesh !== undefined) addMesh(node, node.mesh, worldMatrix);
			for (const child of node.children || []) visit(child, worldMatrix);
		};

		for (const rootIndex of roots) visit(rootIndex, mat4Identity());
		if (!model.meshes.length) throw new Error('El glTF no contiene mallas triangulares compatibles');
		return model;
	}

	Object.assign(BB, {
		COMPONENT_TYPES,
		TYPE_COMPONENTS,
		readComponent,
		getAccessorFloats,
		getAccessorIndices,
		dataUriToArrayBuffer,
		findResourceFile,
		loadGLTFBuffers,
		mat4Identity,
		mat4Multiply,
		mat4FromTRS,
		transformPositions,
		transformNormals,
		expandGLTFIndices,
		gltfMaterialColor,
		parseGLTFFile
	});
})(typeof globalThis !== 'undefined' ? globalThis : this);
