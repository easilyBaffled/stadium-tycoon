// Kenney props (CC0), inlined into a lazily loaded chunk: the artifact host doesn't serve
// .glb files, so the models ship as base64 and are parsed from memory.
import tents from './props-data/decoration-tents.glb?inline';
import truckPurple from './props-data/vehicle-truck-purple.glb?inline';
import truckRed from './props-data/vehicle-truck-red.glb?inline';
import truckYellow from './props-data/vehicle-truck-yellow.glb?inline';
import colormap from './props-data/colormap.png?inline';

function toBuffer(dataUrl: string): ArrayBuffer {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

export const MODELS: Record<string, () => ArrayBuffer> = {
  tents: () => toBuffer(tents),
  'truck-purple': () => toBuffer(truckPurple),
  'truck-red': () => toBuffer(truckRed),
  'truck-yellow': () => toBuffer(truckYellow),
};

export const COLORMAP_DATA_URL: string = colormap;
