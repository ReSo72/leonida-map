/* The pictures of the game are BC7 textures, which few phones can show. This turns one into pixels: each block of 16 bytes
 * has 4 by 4 pixels in one of eight modes. The shapes say which pixels belong together; the anchors have one bit less. */
const bc7 = (() => {
  const SHAPES2 =
    'cccc8888eeeeecc8c880feecfec8ec80c800ffecfe80e800ffe8ff00fff0f000f710008e710008ce008c731031008cce088c31106666366c17e80ff0718e399caaaaf0f05a5a33cc3c3c55aa9696a55a73ce13c8324c3bdc6996c33c99660660027204e44e402720c936936c39c6639c93369cc6817ee718ccf00fcc7744ee22';
  const SHAPES3 =
    'aa6850506a5a50405a5a42005450a0a8a5a50000a0a050505555a0a05a5a5050aa550000aa555500aaaa55009090909094949494a4a4a4a4a9a594502a0a4250a59450400a425054a5a5a50055a0a0a0a8a854546a6a4040a4a450001a1a05000050a4a4aaa590901469691469691400a08585a0aa82141450a4a4506a5a0200a9a580005090a0a8a8a090502424242400aa5500249249242449922450a50a50500aa550aaaa444466660000a5a0a5a050a050a06928692844aaaa4466666600aa44444454a854a89580958096969600a85454a880959580aa14141496960000aaaa1414a05050a0a0a5a5a09600000040804080a9a8a9a8aaaaaa442a4a5254';
  const ANCHORS = [
    'fffffffffffffffff282288f28228822ff6828ff28222ff66268ff22fffff22f',
    '33ff83ff88666533338f336a588685ff8f356a8ff3f5ffff3f55585a5a8dfc33',
    'f883ff38fffffff8f8f3f8f83f6affa8f3faa89a6f8f3668f3ffffffffff3ff8',
  ];
  /* prettier-ignore */
  const MODES = [
    /* subsets, bits of: shape, rotation, index choice, colour, alpha, own p-bit, shared p-bit, index, second index */
    [3, 4, 0, 0, 4, 0, 1, 0, 3, 0], [2, 6, 0, 0, 6, 0, 0, 1, 3, 0], [3, 6, 0, 0, 5, 0, 0, 0, 2, 0],
    [2, 6, 0, 0, 7, 0, 1, 0, 2, 0], [1, 0, 2, 1, 5, 6, 0, 0, 2, 3], [1, 0, 2, 0, 7, 8, 0, 0, 2, 2],
    [1, 0, 0, 0, 7, 7, 1, 0, 4, 0], [2, 6, 0, 0, 5, 5, 1, 0, 2, 0],
  ];
  const WEIGHTS = { 2: [0, 21, 43, 64], 3: [0, 9, 18, 27, 37, 46, 55, 64] };
  WEIGHTS[4] = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
  const ends = new Uint8Array(24); /* two for each subset, with four channels */
  const first = new Uint8Array(16);
  const second = new Uint8Array(16);
  let data, at;

  function bits(count) {
    let value = 0;
    for (let i = 0; i < count; i++, at++) value |= ((data[at >> 3] >> (at & 7)) & 1) << i;
    return value;
  }

  function block(start, out, place, width) {
    at = start * 8;
    let mode = 0;
    while (mode < 8 && !bits(1)) mode++;
    if (mode > 7) return;
    const [subsets, shapeBits, turnBits, chooseBits, colour, alpha, ownP, sharedP, bits1, bits2] = MODES[mode];
    const shape = bits(shapeBits);
    const turn = bits(turnBits);
    const isSwapped = bits(chooseBits);
    const count = subsets * 2;
    for (let c = 0; c < 4; c++)
      for (let e = 0; e < count; e++) ends[e * 4 + c] = c < 3 ? bits(colour) : bits(alpha);
    let colourBits = colour;
    let alphaBits = alpha;
    if (ownP || sharedP) {
      let p = 0;
      for (let e = 0; e < count; e++) {
        if (ownP || !(e & 1)) p = bits(1);
        for (let c = 0; c < 4; c++) ends[e * 4 + c] = (ends[e * 4 + c] << 1) | p;
      }
      colourBits++;
      if (alpha) alphaBits++;
    }
    for (let e = 0; e < count; e++) {
      for (let c = 0; c < 4; c++) {
        const size = c < 3 ? colourBits : alphaBits;
        const value = (ends[e * 4 + c] << (8 - size)) & 255;
        ends[e * 4 + c] = size ? value | (value >> size) : 255;
      }
    }
    const map =
      subsets === 2
        ? parseInt(SHAPES2.substr(shape * 4, 4), 16)
        : subsets === 3
          ? parseInt(SHAPES3.substr(shape * 8, 8), 16)
          : 0;
    const subsetOf = (i) => (subsets === 2 ? (map >>> i) & 1 : subsets === 3 ? (map >>> (i * 2)) & 3 : 0);
    const anchor1 = subsets === 1 ? 0 : parseInt(ANCHORS[subsets - 2][shape], 16);
    const anchor2 = subsets === 3 ? parseInt(ANCHORS[2][shape], 16) : 0;
    for (let i = 0; i < 16; i++) first[i] = bits(bits1 - (i === 0 || i === anchor1 || i === anchor2 ? 1 : 0));
    if (bits2) for (let i = 0; i < 16; i++) second[i] = bits(bits2 - (i === 0 ? 1 : 0));
    const colourIndex = isSwapped ? second : first;
    const colourWeights = WEIGHTS[isSwapped ? bits2 : bits1];
    const alphaIndex = bits2 && !isSwapped ? second : first;
    const alphaWeights = WEIGHTS[bits2 && !isSwapped ? bits2 : bits1];
    for (let i = 0; i < 16; i++) {
      const e = subsetOf(i) * 8;
      const o = place + ((i >> 2) * width + (i & 3)) * 4;
      for (let c = 0; c < 4; c++) {
        const w = c < 3 ? colourWeights[colourIndex[i]] : alphaWeights[alphaIndex[i]];
        out[o + c] = ((64 - w) * ends[e + c] + w * ends[e + 4 + c] + 32) >> 6;
      }
      if (turn) [out[o + turn - 1], out[o + 3]] = [out[o + 3], out[o + turn - 1]];
    }
  }

  return (bytes, width, height) => {
    const out = new Uint8ClampedArray(width * height * 4);
    data = bytes;
    for (let y = 0, start = 0; y < height; y += 4)
      for (let x = 0; x < width; x += 4, start += 16) block(start, out, (y * width + x) * 4, width);
    return out;
  };
})();

/* The older kind, with 8 bytes for each square of 4 x 4 pixels: two colours, and which mix of them each pixel has. */
function bc1(blocks, width, height) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const view = new DataView(blocks.buffer, blocks.byteOffset, blocks.byteLength);
  const parts = (c) => {
    const [r, g, b] = [c >> 11, (c >> 5) & 63, c & 31];
    return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2), 255];
  };
  for (let y = 0, at = 0; y < height; y += 4) {
    for (let x = 0; x < width; x += 4, at += 8) {
      const [first, second] = [view.getUint16(at, true), view.getUint16(at + 2, true)];
      const [a, b] = [parts(first), parts(second)];
      const mix = (p, q) => a.map((v, i) => Math.floor((v * p + b[i] * q) / (p + q)));
      const colours = first > second ? [a, b, mix(2, 1), mix(1, 2)] : [a, b, mix(1, 1), [0, 0, 0, 0]];
      const which = view.getUint32(at + 4, true);
      for (let i = 0; i < 16; i++)
        pixels.set(colours[(which >>> (2 * i)) & 3], ((y + (i >> 2)) * width + x + (i & 3)) * 4);
    }
  }
  return pixels;
}
