import { useMemo } from "react";
import { Color, Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { NEON, RAMP, mixHex } from "./manifest";
import { hazeFade } from "./hazeFade";

/**
 * The bay: the edge the sprawl does not have.
 *
 * A city that runs to the haze in every direction has no edge, and at orbit the
 * county was one field of blocks with nowhere for the eye to rest. The water
 * answers it by refusing to catch the haze near the shore, so it stays a dark
 * mass where the ground around it lifts to violet, and the quay draws a sodium
 * line where the city meets it. Past a few kilometres the water steps into the
 * haze like everything else, so its own horizon is the night rather than a cut.
 *
 * It is built beside the declarative scene rather than in it: the material needs
 * an onBeforeCompile hook, and the plan's own coast (`QUAY`, used by the far
 * field) stops its blocks short of the water.
 */
/** Where the city ends and the water begins, east of the plan. */
export const QUAY = 262;

const BAR = 6;
const REACH = 40000;

export function Bay() {
  const water = useMemo(() => {
    const material = hazeFade(
      new MeshBasicMaterial({ color: new Color(mixHex(RAMP.K0.shade, "#000000", 0.4)), toneMapped: false, fog: false }),
      1,
      6000,
      20000
    );
    const mesh = new Mesh(new PlaneGeometry(REACH - QUAY, REACH * 2), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((QUAY + REACH) / 2, 0.06, 0);
    return mesh;
  }, []);

  const quay = useMemo(() => {
    const material = new MeshBasicMaterial({
      color: new Color(mixHex(RAMP.K0.light, NEON.sodium, 0.4)),
      toneMapped: false,
      fog: false
    });
    const mesh = new Mesh(new PlaneGeometry(BAR, REACH * 2), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(QUAY + BAR / 2, 0.07, 0);
    return mesh;
  }, []);

  return (
    <group>
      <primitive object={water} />
      <primitive object={quay} />
    </group>
  );
}
