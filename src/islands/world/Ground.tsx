import { DoubleSide } from "three";
import { RAMP } from "./manifest";
import { StreetSurface } from "./StreetSurface";

/**
 * The ground the city stands on, in world space at y = 0.
 *
 * It is mounted beside the rig, not inside it: the rig carries the camera's
 * altitude, so a ground parented there rides at eye level and becomes a ceiling
 * — which is what the black band above the city was. Standing still in world
 * space, it closes the frame to the horizon, and because the material is a
 * MeshBasicMaterial with fog on, distance fades it into the same magenta haze
 * the masses fade into.
 *
 * `y` drops the plane below zero for a route whose own ground — the plan's plaza
 * deck and its street strips — is drawn at y = 0 and up. Coplanar with this
 * plane, that ground lost the depth test at an oblique lens and the plaza went
 * black as the camera came down; two units of clearance fixes it and leaves every
 * other route's plane exactly where it was.
 */
export function Ground({ y = 0 }: { y?: number } = {}) {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y, -1800]}>
        <planeGeometry args={[18000, 18000]} />
        <meshBasicMaterial color={RAMP.K0.base} toneMapped={false} side={DoubleSide} fog />
      </mesh>
      <StreetSurface />
    </group>
  );
}
