import { ImageBitmapLoader, Loader, SRGBColorSpace, Texture } from "three";

/**
 * A plate loader that works with no document.
 *
 * `TextureLoader` fetches through an `<img>`, which does not exist in a worker,
 * so the plate loads would throw the moment the scene mounted there. `fetch` +
 * `createImageBitmap` decodes to the same pixels by the same path on both
 * threads — the bitmap holds the file's own bytes, and the texture carries the
 * sRGB tag the shader has always read it with.
 */
const decode = new ImageBitmapLoader();
decode.setOptions({ colorSpaceConversion: "none", premultiplyAlpha: "none" });

export class PlateTextureLoader extends Loader<Texture> {
  load(
    url: string,
    onLoad?: (texture: Texture) => void,
    onProgress?: (event: ProgressEvent) => void,
    onError?: (event: unknown) => void
  ): Texture {
    const texture = new Texture();
    decode.load(
      url,
      (bitmap) => {
        texture.image = bitmap;
        texture.colorSpace = SRGBColorSpace;
        texture.needsUpdate = true;
        onLoad?.(texture);
      },
      onProgress,
      onError
    );
    return texture;
  }
}
