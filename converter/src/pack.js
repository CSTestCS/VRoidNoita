// Packs baked frames into a texture atlas and writes the Lua description used by the mod.

const PAD = 2; // transparent gap between images, filled with dilated colors to avoid dark fringes

/** Scale an image down by factor (0..1], keeping straight alpha correct. */
export function scaleImage(img, factor) {
  if (factor >= 0.999) return img;
  const w = Math.max(1, Math.round(img.w * factor));
  const h = Math.max(1, Math.round(img.h * factor));
  const out = new Uint8ClampedArray(w * h * 4);
  const sx = img.w / w, sy = img.h / h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
      for (let yy = y0; yy < y1 && yy < img.h; yy++) {
        for (let xx = x0; xx < x1 && xx < img.w; xx++) {
          const i = (yy * img.w + xx) * 4;
          const al = img.data[i + 3] / 255;
          r += img.data[i] * al; g += img.data[i + 1] * al; b += img.data[i + 2] * al; a += al; n++;
        }
      }
      const o = (y * w + x) * 4;
      if (a > 0) {
        out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; out[o + 3] = (a / n) * 255;
      }
    }
  }
  return { data: out, w, h, ox: Math.round(img.ox * factor), oy: Math.round(img.oy * factor) };
}

/** Shelf packing. items: [{w,h}] -> returns {width,height,placements:[{x,y}]} or null when it does not fit. */
function shelfPack(items, width, maxHeight) {
  const order = items.map((it, i) => i).sort((a, b) => items[b].h - items[a].h || items[b].w - items[a].w);
  const placements = new Array(items.length);
  let x = 0, y = 0, shelfH = 0;
  for (const i of order) {
    const w = items[i].w + PAD * 2, h = items[i].h + PAD * 2;
    if (w > width) return null;
    if (x + w > width) { y += shelfH; x = 0; shelfH = 0; }
    if (y + h > maxHeight) return null;
    placements[i] = { x: x + PAD, y: y + PAD };
    x += w;
    shelfH = Math.max(shelfH, h);
  }
  return { width, height: y + shelfH, placements };
}

function nextPow2(v) { let p = 1; while (p < v) p *= 2; return p; }

/** Find the smallest atlas (power of two sides, at most maxSize) that holds every image. */
export function planAtlas(images, maxSize) {
  let best = null;
  for (let w = 256; w <= maxSize; w *= 2) {
    const res = shelfPack(images, w, maxSize);
    if (!res) continue;
    const h = nextPow2(res.height);
    if (h > maxSize) continue;
    const area = w * h;
    if (!best || area < best.area || (area === best.area && Math.abs(w - h) < Math.abs(best.width - best.height))) {
      best = { ...res, width: w, height: h, area };
    }
  }
  return best;
}

export function totalArea(images) {
  return images.reduce((s, im) => s + (im.w + PAD * 2) * (im.h + PAD * 2), 0);
}

/** Draw the atlas into RGBA pixels, with color dilation into the transparent padding. */
export function renderAtlas(images, plan) {
  const W = plan.width, H = plan.height;
  const px = new Uint8ClampedArray(W * H * 4);
  images.forEach((im, i) => {
    const p = plan.placements[i];
    for (let y = 0; y < im.h; y++) {
      px.set(im.data.subarray(y * im.w * 4, (y + 1) * im.w * 4), ((p.y + y) * W + p.x) * 4);
    }
  });
  // dilate colors into fully transparent pixels (alpha stays 0) so bilinear filtering has no dark halo
  const hasColor = (a, q) => a[q + 3] > 0 || (a[q] | a[q + 1] | a[q + 2]) !== 0;
  images.forEach((im, i) => {
    const p = plan.placements[i];
    const x0 = Math.max(0, p.x - PAD), y0 = Math.max(0, p.y - PAD);
    const x1 = Math.min(W - 1, p.x + im.w + PAD - 1), y1 = Math.min(H - 1, p.y + im.h + PAD - 1);
    for (let pass = 0; pass < PAD + 1; pass++) {
      const updates = [];
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const o = (y * W + x) * 4;
          if (hasColor(px, o)) continue;
          let r = 0, g = 0, b = 0, n = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const yy = y + dy; if (yy < y0 || yy > y1) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const xx = x + dx; if (xx < x0 || xx > x1 || (dx === 0 && dy === 0)) continue;
              const q = (yy * W + xx) * 4;
              if (hasColor(px, q)) { r += px[q]; g += px[q + 1]; b += px[q + 2]; n++; }
            }
          }
          if (n > 0) updates.push(o, r / n, g / n, b / n);
        }
      }
      for (let k = 0; k < updates.length; k += 4) {
        px[updates[k]] = Math.max(1, updates[k + 1]); px[updates[k] + 1] = updates[k + 2]; px[updates[k] + 2] = updates[k + 3];
      }
    }
  });
  return { width: W, height: H, pixels: px };
}

function num(v) { return Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000); }

function luaString(s) {
  return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/[\x00-\x1f]/g, '') + '"';
}

/**
 * anims: { slotId: { fps, loop, vel:[x,y], frames:[{ layers:[img|null x3], pivots:[p1,p2] }] } }
 * frameIndex: Map(img -> atlas placement index)
 */
export function buildLua({ name, author, atlasPath, plan, heightPx, defaultHeight, anims, images, arm, variantScale = 0.7 }) {
  const index = new Map(images.map((im, i) => [im, i]));
  const lines = [];
  lines.push('-- Generated by the VRoid Noita Converter. Do not edit by hand, re-run the converter instead.');
  lines.push('return {');
  lines.push('\tformat = 2,');
  lines.push(`\tname = ${luaString(name)},`);
  lines.push(`\tauthor = ${luaString(author || '')},`);
  lines.push(`\tbuilt = ${luaString(new Date().toLocaleString())},`);
  lines.push(`\tatlas = ${luaString(atlasPath)},`);
  lines.push(`\tatlas_w = ${plan.width}, atlas_h = ${plan.height},`);
  lines.push(`\theight_px = ${num(heightPx)},`);
  lines.push(`\tdefault_height = ${num(defaultHeight)},`);
  lines.push('\tfoot_offset = 3,');
  lines.push(`\tvariant_scale = ${num(variantScale)},`);
  // frame layout: 1-18 body/hair/cloth (x,y,w,h,ox,oy), 19-20 pivots, 21-22 shoulder,
  // 23-46 hair variants back/front/up/down, 47-70 cloth variants
  const rect = (im) => {
    if (!im) return [0, 0, 0, 0, 0, 0];
    const p = plan.placements[index.get(im)];
    return [p.x, p.y, im.w, im.h, im.ox, im.oy];
  };
  if (arm) {
    const r = rect(arm.img);
    lines.push(`\tarm = { x = ${r[0]}, y = ${r[1]}, w = ${r[2]}, h = ${r[3]}, ox = ${r[4]}, oy = ${r[5]}, hand_x = ${num(arm.hand[0])}, hand_y = ${num(arm.hand[1])} },`);
  }
  lines.push('\tanims = {');
  for (const [slot, a] of Object.entries(anims)) {
    lines.push(`\t\t${slot} = { fps = ${num(a.fps)}, loop = ${a.loop ? 'true' : 'false'}, vx = ${num(a.vel[0])}, vy = ${num(a.vel[1])}, frames = {`);
    for (const f of a.frames) {
      const parts = [];
      for (let l = 0; l < 3; l++) parts.push(...rect(f.layers[l]));
      parts.push(f.pivots[0] ?? 'nil', f.pivots[1] ?? 'nil');
      parts.push(f.shoulder ? f.shoulder[0] : 'nil', f.shoulder ? f.shoulder[1] : 'nil');
      const v = f.variants || { hair: [], cloth: [] };
      for (let i = 0; i < 4; i++) parts.push(...rect(v.hair[i]));
      for (let i = 0; i < 4; i++) parts.push(...rect(v.cloth[i]));
      lines.push(`\t\t\t{ ${parts.map((v) => (typeof v === 'number' ? num(v) : v)).join(', ')} },`);
    }
    lines.push('\t\t} },');
  }
  lines.push('\t},');
  lines.push('}');
  return lines.join('\n') + '\n';
}
