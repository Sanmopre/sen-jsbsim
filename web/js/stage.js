// Lets Cesium draw what is built with three.js: aircraft, trails, smoke, shots. They stand in the same picture as the ground, so mountains hide them.
import { Cesium } from './cesium.js';

const { BlendingState, BoundingSphere, Buffer, BufferUsage, Color, ComponentDatatype, DrawCommand, IndexDatatype, Matrix4, Pass, PrimitiveType, RenderState, ShaderProgram, VertexArray } = Cesium;
const PLACES = { position: 0, normal: 1, color: 2, size: 3 };

const VERTEX = `
in vec3 position;
#ifdef LIT
in vec3 normal;
out vec3 v_normal;
#endif
#ifdef COLOURS
in vec4 color;
out vec4 v_colour;
#endif
#ifdef DOTS
in float size;
#endif
void main() {
    gl_Position = czm_modelViewProjection * vec4(position, 1.0);
#ifdef LIT
    v_normal = mat3(czm_model) * normal;
#endif
#ifdef COLOURS
    v_colour = color;
#endif
#ifdef DOTS
    // At least a few pixels wide, so that they show from far away.
    gl_PointSize = max(4.0, size * 0.5 * czm_viewport.w * czm_projection[1][1] / gl_Position.w);
#endif
}`;

// The sun stands in the north-west at any time of day. All light in linear colours, as three.js has them.
const FRAGMENT = `
uniform vec4 u_colour;
uniform float u_heat;
#ifdef LIT
in vec3 v_normal;
uniform vec3 u_up;
uniform vec3 u_sun;
#endif
#ifdef COLOURS
in vec4 v_colour;
#endif
void main() {
    vec4 colour = u_colour;
#ifdef COLOURS
    colour *= v_colour;
#endif
#ifdef DOTS
    colour.a *= 1.0 - smoothstep(0.06, 0.5, length(gl_PointCoord - 0.5));
#endif
#ifdef LIT
    vec3 n = normalize(gl_FrontFacing ? v_normal : -v_normal);
    vec3 sky = mix(vec3(0.11, 0.13, 0.093), vec3(0.79, 0.87, 0.94), 0.5 + 0.5 * dot(n, u_up));
    float shape = 0.62 + 0.38 * abs(dot(n, u_sun));
    colour.rgb *= 0.7 * (sky + max(0.0, dot(n, u_sun)) * vec3(1.0, 0.89, 0.72));
#endif
#ifdef LIT
    colour.rgb = mix(colour.rgb, vec3(0.36 * shape), u_heat); // in infrared all that is warm shines, whatever its colour
#else
    colour.rgb = mix(colour.rgb, vec3(1.0), 0.8 * u_heat);
#endif
    out_FragColor = vec4(pow(colour.rgb, vec3(1.0 / 2.2)), colour.a);
}`;

export class Stage {
    up = { x: 0, y: 0, z: 1 };  // where the light comes from: towards the sky, and towards the sun
    sun = { x: 0, y: 0, z: 1 };
    heat = 0;                   // 1 draws an infrared picture
    #root;
    #frame = null;
    #commands = new WeakMap(); // of an object of three.js
    #arrays = new Map();       // of a geometry: { array, buffers: { name: { buffer, version } } }

    constructor(root) {
        this.#root = root;
    }

    // The earth.js frame that everything is placed in.
    set frame(frame) {
        this.#frame = Matrix4.fromArray(frame.matrix.elements);
    }

    // Cesium asks for this in each picture.
    update(state) {
        if (!this.#frame || !state.passes.render) return;
        this.#root.updateMatrixWorld();
        this.#root.traverseVisible(object => { if (object.geometry) this.#show(object, state); });
    }

    isDestroyed() { return false; }

    #show(object, { context, commandList }) {
        const { geometry, material } = object, { index, drawRange, attributes } = geometry;
        const count = Math.min(drawRange.count, (index ?? attributes.position)?.count ?? 0);
        if (!count) return;
        let command = this.#commands.get(object);
        if (!command) this.#commands.set(object, (command = this.#command(object, context)));
        const array = this.#array(geometry, context);
        if (command.vertexArray !== array) command.vertexArray = array;
        if (command.count !== count) command.count = count;
        Matrix4.multiplyTransformation(this.#frame, Matrix4.fromArray(object.matrixWorld.elements, 0, scratch), command.modelMatrix);
        // Cesium sorts what is transparent by its distance. Trails and the like reach from here to there.
        Matrix4.getTranslation(command.modelMatrix, command.boundingVolume.center);
        command.boundingVolume.radius = object.frustumCulled ? 30 * object.matrixWorld.getMaxScaleOnAxis() : 2e6;
        commandList.push(command);
    }

    #command(object, context) {
        const { material } = object, { transparent, vertexColors, isMeshLambertMaterial: lit, isPointsMaterial: dots } = material;
        const defines = `${lit ? '#define LIT\n' : ''}${vertexColors ? '#define COLOURS\n' : ''}${dots ? '#define DOTS\n' : ''}`;
        const colour = new Color();
        const u_colour = () => { const { color: { r, g, b }, opacity } = material; return Object.assign(colour, { red: r, green: g, blue: b, alpha: opacity }); };
        const uniformMap = { u_colour, u_up: () => this.up, u_sun: () => this.sun, u_heat: () => this.heat };
        return new DrawCommand({
            owner: this, cull: false, modelMatrix: new Matrix4(), boundingVolume: new BoundingSphere(), uniformMap,
            primitiveType: object.isPoints ? PrimitiveType.POINTS : object.isLineSegments ? PrimitiveType.LINES : object.isLine ? PrimitiveType.LINE_STRIP : PrimitiveType.TRIANGLES,
            shaderProgram: ShaderProgram.fromCache({ context, vertexShaderSource: defines + VERTEX, fragmentShaderSource: defines + FRAGMENT, attributeLocations: PLACES }),
            renderState: RenderState.fromCache({ depthTest: { enabled: true }, depthMask: material.depthWrite && !transparent, blending: transparent ? BlendingState.ALPHA_BLEND : undefined }),
            pass: transparent ? Pass.TRANSLUCENT : Pass.OPAQUE,
        });
    }

    #array(geometry, context) {
        let known = this.#arrays.get(geometry);
        if (!known) {
            const buffers = {}, { index } = geometry;
            const attributes = Object.keys(PLACES).filter(name => geometry.attributes[name]).map(name => {
                const { array, itemSize, usage, version } = geometry.attributes[name];
                const buffer = Buffer.createVertexBuffer({ context, typedArray: array, usage: usage === 35048 ? BufferUsage.DYNAMIC_DRAW : BufferUsage.STATIC_DRAW });
                buffers[name] = { buffer, version };
                return { index: PLACES[name], vertexBuffer: buffer, componentsPerAttribute: itemSize, componentDatatype: ComponentDatatype.FLOAT };
            });
            const indexBuffer = index && Buffer.createIndexBuffer({
                context, typedArray: index.array, usage: BufferUsage.STATIC_DRAW, indexDatatype: index.array.BYTES_PER_ELEMENT === 4 ? IndexDatatype.UNSIGNED_INT : IndexDatatype.UNSIGNED_SHORT,
            });
            known = { array: new VertexArray({ context, attributes, indexBuffer: indexBuffer ?? undefined }), buffers };
            this.#arrays.set(geometry, known);
            geometry.addEventListener('dispose', () => {
                this.#arrays.get(geometry)?.array.destroy();
                this.#arrays.delete(geometry);
            });
        }
        for (const [name, was] of Object.entries(known.buffers)) {
            const { array, version } = geometry.attributes[name];
            if (version === was.version) continue;
            was.version = version;
            was.buffer.copyFromArrayView(array);
        }
        return known.array;
    }
}

const scratch = new Matrix4();
