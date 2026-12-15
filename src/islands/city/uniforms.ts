import { ShaderMaterial, type IUniform, type ShaderMaterialParameters } from "three";

export type Uniforms = Record<string, IUniform>;

interface Options extends ShaderMaterialParameters {
  name: string;
  uniforms: Uniforms;
}

const BUILTIN = new Set([
  "cameraPosition",
  "cameraDirection",
  "viewMatrix",
  "modelMatrix",
  "modelViewMatrix",
  "projectionMatrix",
  "normalMatrix",
  "color",
  "map",
  "uv",
  "position",
  "normal"
]);

/**
 * Every ShaderMaterial in this scene is built here, and every uniform the
 * shader declares is checked against the uniforms object at construction.
 *
 * The prototype that shipped a black canvas set `fog: true` on a ShaderMaterial
 * whose uniforms had no fogColor/fogDensity. three's renderer reads
 * `uniforms.fogColor.value` for any material with fog enabled, so the first
 * composer.render() threw "Cannot read properties of undefined (reading
 * 'value')" and nothing painted. This factory refuses that material instead.
 */
export function createShaderMaterial(options: Options): ShaderMaterial {
  const { name, uniforms, ...rest } = options;

  if (rest.fog === true) {
    const required = ["fogColor", "fogDensity", "fogNear", "fogFar"];
    const missing = required.filter((key) => !(key in uniforms));
    if (missing.length) {
      throw new Error(
        `ShaderMaterial "${name}" sets fog:true without ${missing.join(", ")} in uniforms`
      );
    }
  }

  const material = new ShaderMaterial({ ...rest, uniforms });
  material.name = name;

  const declared = new Set(Object.keys(uniforms));
  const source = `${options.vertexShader ?? ""}\n${options.fragmentShader ?? ""}`;
  const declaredInCode = new Set<string>();
  const re = /uniform\s+(?:lowp|mediump|highp\s+)?[A-Za-z0-9_]+\s+([A-Za-z0-9_]+)\s*;/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source))) declaredInCode.add(match[1]);

  const missing = [...declaredInCode].filter((key) => !declared.has(key) && !BUILTIN.has(key));
  if (missing.length) {
    throw new Error(
      `ShaderMaterial "${name}" reads uniforms that were never declared: ${missing.join(", ")}`
    );
  }

  return material;
}

/** Safe uniform write: never touch `.value` on a key that is not there. */
export function setUniform(material: ShaderMaterial, key: string, value: unknown): boolean {
  const uniform = material.uniforms[key];
  if (!uniform) return false;
  uniform.value = value;
  return true;
}
