// Zero-dependency offline ISO/IEC 18004 QR Code encoder & decoder (Versions 1-10)
const QRCode = (() => {
  // -------------------------------------------------------------------------
  // GF(256) arithmetic (primitive polynomial 0x11d)
  // -------------------------------------------------------------------------
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function gfInv(a) {
    if (a === 0) throw new Error("GF(256) divide by zero");
    return GF_EXP[255 - GF_LOG[a]];
  }

  function gfPolyMul(p, q) {
    const out = new Uint8Array(p.length + q.length - 1);
    for (let i = 0; i < p.length; i++) {
      for (let j = 0; j < q.length; j++) {
        out[i + j] ^= gfMul(p[i], q[j]);
      }
    }
    return out;
  }

  function rsGeneratorPoly(ecCount) {
    let g = new Uint8Array([1]);
    for (let i = 0; i < ecCount; i++) {
      g = gfPolyMul(g, new Uint8Array([1, GF_EXP[i]]));
    }
    return g;
  }

  function rsComputeEC(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const rem = new Uint8Array(ecCount);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[ecCount - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecCount; j++) {
          rem[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return rem;
  }

  // Berlekamp-Massey + Chien search + Forney RS decoder (poly highest-degree-first)
  function rsDecodeBlock(received, ecCount) {
    const n = received.length;
    const syndromes = new Uint8Array(ecCount);
    let hasError = false;
    for (let i = 0; i < ecCount; i++) {
      const x = GF_EXP[i];
      let val = 0;
      for (let j = 0; j < n; j++) {
        val = gfMul(val, x) ^ received[j];
      }
      syndromes[i] = val;
      if (val !== 0) hasError = true;
    }
    if (!hasError) return new Uint8Array(received);

    // Berlekamp-Massey algorithm (C in lowest-degree-first order: C[0] = 1)
    let C = new Uint8Array([1]);
    let B = new Uint8Array([1]);
    let L = 0;
    let m = 1;
    let b = 1;
    for (let r = 0; r < ecCount; r++) {
      let d = syndromes[r];
      for (let i = 1; i <= L; i++) {
        if (i < C.length) d ^= gfMul(C[i], syndromes[r - i]);
      }
      if (d === 0) {
        m++;
      } else {
        const T = C.slice();
        const coef = gfMul(d, gfInv(b));
        const needed = Math.max(C.length, B.length + m);
        const nextC = new Uint8Array(needed);
        nextC.set(C);
        for (let i = 0; i < B.length; i++) {
          nextC[i + m] ^= gfMul(coef, B[i]);
        }
        C = nextC;
        if (2 * L <= r) {
          L = r + 1 - L;
          B = T;
          b = d;
          m = 1;
        } else {
          m++;
        }
      }
    }

    if (L * 2 > ecCount) return null;

    // Chien search for error positions (power p = n - 1 - idx corresponds to X_k = alpha^p)
    const errPowers = [];
    const errPositions = [];
    for (let p = 0; p < n; p++) {
      const xInv = p === 0 ? 1 : GF_EXP[255 - p];
      let val = 0;
      let pow = 1;
      for (let i = 0; i < C.length; i++) {
        val ^= gfMul(C[i], pow);
        pow = gfMul(pow, xInv);
      }
      if (val === 0) {
        errPowers.push(p);
        errPositions.push(n - 1 - p);
      }
    }
    if (errPositions.length !== L) return null;

    // Error evaluator polynomial Omega(x) = S(x) * C(x) mod x^ecCount (lowest-degree-first)
    const omega = new Uint8Array(ecCount);
    for (let i = 0; i < ecCount; i++) {
      for (let j = 0; j < C.length; j++) {
        if (i + j < ecCount) omega[i + j] ^= gfMul(syndromes[i], C[j]);
      }
    }

    // Formal derivative C'(x) in GF(2^m): odd powers only, shifted down by 1
    const corrected = new Uint8Array(received);
    for (let k = 0; k < errPositions.length; k++) {
      const p = errPowers[k];
      const Xk = GF_EXP[p];
      const XkInv = p === 0 ? 1 : GF_EXP[255 - p];

      let num = 0;
      let xPow = 1;
      for (let i = 0; i < ecCount; i++) {
        num ^= gfMul(omega[i], xPow);
        xPow = gfMul(xPow, XkInv);
      }
      num = gfMul(num, Xk);

      let den = 0;
      let xPow2 = 1;
      const xInv2 = gfMul(XkInv, XkInv);
      for (let i = 1; i < C.length; i += 2) {
        den ^= gfMul(C[i], xPow2);
        xPow2 = gfMul(xPow2, xInv2);
      }
      if (den === 0) return null;
      corrected[errPositions[k]] ^= gfMul(num, gfInv(den));
    }

    // Verify all syndromes are zero after correction
    for (let i = 0; i < ecCount; i++) {
      const x = GF_EXP[i];
      let val = 0;
      for (let j = 0; j < n; j++) {
        val = gfMul(val, x) ^ corrected[j];
      }
      if (val !== 0) return null;
    }
    return corrected;
  }

  // -------------------------------------------------------------------------
  // ISO/IEC 18004 Tables (Versions 1-10)
  // -------------------------------------------------------------------------
  const ALIGN_POS = [
    null,
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50]
  ];

  // EC level format bits -> [block groups: [count, dataCW, ecCW]]
  const BLOCK_TABLES = {
    // M (00)
    0: [
      null,
      [[1, 16, 10]],
      [[1, 28, 16]],
      [[1, 44, 26]],
      [[2, 32, 18]],
      [[2, 43, 24]],
      [[4, 27, 16]],
      [[4, 31, 18]],
      [[2, 38, 22], [2, 39, 22]],
      [[3, 36, 22], [2, 37, 22]],
      [[4, 43, 26], [1, 44, 26]]
    ],
    // L (01)
    1: [
      null,
      [[1, 19, 7]],
      [[1, 34, 10]],
      [[1, 55, 15]],
      [[1, 80, 20]],
      [[1, 108, 26]],
      [[2, 68, 18]],
      [[2, 78, 20]],
      [[2, 97, 24]],
      [[2, 116, 30]],
      [[2, 68, 18], [2, 69, 18]]
    ],
    // H (10)
    2: [
      null,
      [[1, 9, 17]],
      [[1, 16, 28]],
      [[2, 13, 22]],
      [[4, 9, 16]],
      [[2, 11, 22], [2, 12, 22]],
      [[4, 15, 28]],
      [[4, 13, 26], [1, 14, 26]],
      [[4, 14, 26], [2, 15, 26]],
      [[4, 12, 24], [4, 13, 24]],
      [[6, 15, 28], [2, 16, 28]]
    ],
    // Q (11)
    3: [
      null,
      [[1, 13, 13]],
      [[1, 22, 22]],
      [[2, 17, 18]],
      [[2, 24, 26]],
      [[2, 15, 18], [2, 16, 18]],
      [[4, 19, 24]],
      [[2, 14, 18], [4, 15, 18]],
      [[4, 18, 22], [2, 19, 22]],
      [[4, 16, 20], [4, 17, 20]],
      [[6, 19, 24], [2, 20, 24]]
    ]
  };

  function expandBlocks(groups) {
    const out = [];
    for (const [count, dataCW, ecCW] of groups) {
      for (let i = 0; i < count; i++) out.push({ dataCW, ecCW });
    }
    return out;
  }

  function totalDataCW(ecBits, version) {
    const groups = BLOCK_TABLES[ecBits][version];
    let sum = 0;
    for (const [count, dataCW] of groups) sum += count * dataCW;
    return sum;
  }

  function bchFormat(data5) {
    const g = 0x537;
    let d = data5 << 10;
    for (let i = 14; i >= 10; i--) {
      if ((d >> i) & 1) d ^= g << (i - 10);
    }
    return ((data5 << 10) | d) ^ 0x5412;
  }

  function bchVersion(version) {
    const g = 0x1f25;
    let d = version << 12;
    for (let i = 17; i >= 12; i--) {
      if ((d >> i) & 1) d ^= g << (i - 12);
    }
    return (version << 12) | d;
  }

  const FORMAT_CANDIDATES = (() => {
    const list = [];
    for (let ec = 0; ec < 4; ec++) {
      for (let mask = 0; mask < 8; mask++) {
        list.push({ ec, mask, bits: bchFormat((ec << 3) | mask) });
      }
    }
    return list;
  })();

  const VERSION_CANDIDATES = (() => {
    const list = [];
    for (let v = 7; v <= 10; v++) {
      list.push({ version: v, bits: bchVersion(v) });
    }
    return list;
  })();

  function hamming(a, b) {
    let x = a ^ b;
    let c = 0;
    while (x) {
      c += x & 1;
      x >>>= 1;
    }
    return c;
  }

  function maskFn(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  // -------------------------------------------------------------------------
  // UTF-8 helpers (works in both browser and Node)
  // -------------------------------------------------------------------------
  function utf8Encode(str) {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(str);
    }
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      let code = str.charCodeAt(i);
      if (code < 0x80) bytes.push(code);
      else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else {
        bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    }
    return new Uint8Array(bytes);
  }

  function utf8Decode(bytes) {
    if (typeof TextDecoder !== "undefined") {
      return new TextDecoder("utf-8").decode(bytes);
    }
    let out = "";
    for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }

  // -------------------------------------------------------------------------
  // Function-pattern matrix builder (shared by encoder & decoder)
  // -------------------------------------------------------------------------
  function buildFunctionMask(version) {
    const size = 21 + 4 * (version - 1);
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
    const modules = Array.from({ length: size }, () => new Uint8Array(size));

    function setFunc(r, c, val) {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      isFunc[r][c] = 1;
      modules[r][c] = val ? 1 : 0;
    }

    function placeFinder(topR, leftC) {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = topR + dr;
          const c = leftC + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const isDark = inOuter && (
            dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
          );
          setFunc(r, c, isDark);
        }
      }
    }

    placeFinder(0, 0);
    placeFinder(0, size - 7);
    placeFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFunc(6, i, i % 2 === 0);
      setFunc(i, 6, i % 2 === 0);
    }

    // Alignment patterns
    const coords = ALIGN_POS[version];
    for (const ar of coords) {
      for (const ac of coords) {
        if ((ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dist = Math.max(Math.abs(dr), Math.abs(dc));
            setFunc(ar + dr, ac + dc, dist === 0 || dist === 2);
          }
        }
      }
    }

    // Dark module
    setFunc(size - 8, 8, 1);

    // Reserve format info bits
    for (let i = 0; i <= 5; i++) { setFunc(8, i, 0); setFunc(i, 8, 0); }
    setFunc(8, 7, 0);
    setFunc(8, 8, 0);
    setFunc(7, 8, 0);
    for (let i = 0; i < 7; i++) setFunc(size - 1 - i, 8, 0);
    for (let i = 0; i < 8; i++) setFunc(8, size - 8 + i, 0);

    // Version info bits (V7-V10)
    if (version >= 7) {
      const vbits = bchVersion(version);
      for (let i = 0; i < 18; i++) {
        const bit = (vbits >> i) & 1;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        setFunc(a, b, bit);
        setFunc(b, a, bit);
      }
    }

    return { size, isFunc, modules };
  }

  function applyFormatBits(modules, size, formatBits) {
    // Copy 1: top-left (bit 14 -> MSB, bit 0 -> LSB)
    for (let i = 0; i <= 5; i++) modules[8][i] = (formatBits >> (14 - i)) & 1;
    modules[8][7] = (formatBits >> 8) & 1;
    modules[8][8] = (formatBits >> 7) & 1;
    modules[7][8] = (formatBits >> 6) & 1;
    for (let i = 0; i <= 5; i++) modules[5 - i][8] = (formatBits >> (5 - i)) & 1;
    // Copy 2: bottom-left (14..8) & top-right (7..0)
    for (let i = 0; i < 7; i++) modules[size - 1 - i][8] = (formatBits >> (14 - i)) & 1;
    for (let i = 0; i < 8; i++) modules[8][size - 8 + i] = (formatBits >> (7 - i)) & 1;
  }

  // -------------------------------------------------------------------------
  // Encoder (EC Level M, Byte mode, Versions 1-10)
  // -------------------------------------------------------------------------
  function computePenalty(modules, size) {
    let score = 0;
    // Rule 1: 5+ consecutive same-color modules in row or col
    for (let r = 0; r < size; r++) {
      let runLen = 1;
      for (let c = 1; c < size; c++) {
        if (modules[r][c] === modules[r][c - 1]) {
          runLen++;
        } else {
          if (runLen >= 5) score += 3 + (runLen - 5);
          runLen = 1;
        }
      }
      if (runLen >= 5) score += 3 + (runLen - 5);
    }
    for (let c = 0; c < size; c++) {
      let runLen = 1;
      for (let r = 1; r < size; r++) {
        if (modules[r][c] === modules[r - 1][c]) {
          runLen++;
        } else {
          if (runLen >= 5) score += 3 + (runLen - 5);
          runLen = 1;
        }
      }
      if (runLen >= 5) score += 3 + (runLen - 5);
    }
    // Rule 2: 2x2 blocks of same color
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = modules[r][c];
        if (modules[r][c + 1] === v && modules[r + 1][c] === v && modules[r + 1][c + 1] === v) {
          score += 3;
        }
      }
    }
    // Rule 3: finder-like pattern 1:1:3:1:1 with 4 light modules on either side
    const patA = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    const patB = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c <= size - 11; c++) {
        let mA = true, mB = true;
        for (let k = 0; k < 11; k++) {
          if (modules[r][c + k] !== patA[k]) mA = false;
          if (modules[r][c + k] !== patB[k]) mB = false;
        }
        if (mA || mB) score += 40;
      }
    }
    for (let c = 0; c < size; c++) {
      for (let r = 0; r <= size - 11; r++) {
        let mA = true, mB = true;
        for (let k = 0; k < 11; k++) {
          if (modules[r + k][c] !== patA[k]) mA = false;
          if (modules[r + k][c] !== patB[k]) mB = false;
        }
        if (mA || mB) score += 40;
      }
    }
    // Rule 4: dark module balance
    let dark = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) dark += modules[r][c];
    }
    const total = size * size;
    const pct = (dark * 100) / total;
    const k = Math.floor(Math.abs(pct - 50) / 5);
    score += k * 10;
    return score;
  }

  function encode(text) {
    const bytes = utf8Encode(String(text));
    const ecBits = 0; // EC Level M
    let version = 0;
    for (let v = 1; v <= 10; v++) {
      const cap = totalDataCW(ecBits, v);
      const countBits = v <= 9 ? 8 : 16;
      const neededBits = 4 + countBits + bytes.length * 8;
      if (Math.ceil(neededBits / 8) <= cap) {
        version = v;
        break;
      }
    }
    if (!version) {
      throw new Error(`Payload too long for QR Versions 1-10 EC-M (${bytes.length} bytes)`);
    }

    const dataCap = totalDataCW(ecBits, version);
    const countBits = version <= 9 ? 8 : 16;
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, countBits);
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

    // Terminator (up to 4 zero bits)
    const maxBits = dataCap * 8;
    const termLen = Math.min(4, maxBits - bits.length);
    pushBits(0, termLen);
    // Byte align
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCodewords = new Uint8Array(dataCap);
    for (let i = 0; i < bits.length / 8; i++) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
      dataCodewords[i] = b;
    }
    // Pad bytes 0xEC, 0x11
    let padIdx = 0;
    for (let i = bits.length / 8; i < dataCap; i++) {
      dataCodewords[i] = padIdx % 2 === 0 ? 0xec : 0x11;
      padIdx++;
    }

    // Split into RS blocks & compute EC
    const blocks = expandBlocks(BLOCK_TABLES[ecBits][version]);
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    let maxDataLen = 0;
    let maxEcLen = 0;
    for (const blk of blocks) {
      const slice = dataCodewords.slice(offset, offset + blk.dataCW);
      offset += blk.dataCW;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEC(slice, blk.ecCW));
      if (blk.dataCW > maxDataLen) maxDataLen = blk.dataCW;
      if (blk.ecCW > maxEcLen) maxEcLen = blk.ecCW;
    }

    // Interleave data codewords, then EC codewords
    const finalBytes = [];
    for (let i = 0; i < maxDataLen; i++) {
      for (const db of dataBlocks) {
        if (i < db.length) finalBytes.push(db[i]);
      }
    }
    for (let i = 0; i < maxEcLen; i++) {
      for (const eb of ecBlocks) {
        if (i < eb.length) finalBytes.push(eb[i]);
      }
    }

    // Build base matrix with function patterns
    const { size, isFunc, modules: base } = buildFunctionMask(version);

    // Place data bits in zig-zag order
    const streamBits = [];
    for (const b of finalBytes) {
      for (let i = 7; i >= 0; i--) streamBits.push((b >> i) & 1);
    }

    let bitIdx = 0;
    let upward = true;
    for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
      if (rightCol === 6) rightCol = 5;
      for (let step = 0; step < size; step++) {
        const r = upward ? (size - 1 - step) : step;
        for (let dc = 0; dc < 2; dc++) {
          const c = rightCol - dc;
          if (!isFunc[r][c]) {
            base[r][c] = bitIdx < streamBits.length ? streamBits[bitIdx] : 0;
            bitIdx++;
          }
        }
      }
      upward = !upward;
    }

    // Pick lowest-penalty mask
    let bestMask = 0;
    let bestScore = Infinity;
    let bestModules = null;
    for (let mask = 0; mask < 8; mask++) {
      const cand = base.map((row, r) => row.map((v, c) => (isFunc[r][c] ? v : (v ^ (maskFn(mask, r, c) ? 1 : 0)))));
      const fmt = bchFormat((ecBits << 3) | mask);
      applyFormatBits(cand, size, fmt);
      const score = computePenalty(cand, size);
      if (score < bestScore) {
        bestScore = score;
        bestMask = mask;
        bestModules = cand;
      }
    }

    return {
      version,
      size,
      ecLevel: "M",
      mask: bestMask,
      modules: bestModules
    };
  }

  function toSvg(text, opts = {}) {
    const qr = encode(text);
    const margin = opts.margin ?? 4;
    const size = qr.size;
    const total = size + margin * 2;
    const dark = opts.darkColor || "#000000";
    const light = opts.lightColor || "#ffffff";
    const px = opts.pixelSize || 240;

    let pathD = "";
    for (let r = 0; r < size; r++) {
      const row = qr.modules[r];
      let c = 0;
      while (c < size) {
        if (row[c]) {
          let run = 1;
          while (c + run < size && row[c + run]) run++;
          pathD += `M${c + margin},${r + margin}h${run}v1h-${run}z`;
          c += run;
        } else {
          c++;
        }
      }
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="${total}" height="${total}" fill="${light}"/><path d="${pathD}" fill="${dark}"/></svg>`;
  }

  function toCanvas(canvas, text, opts = {}) {
    const qr = encode(text);
    const margin = opts.margin ?? 4;
    const scale = opts.scale ?? 6;
    const total = (qr.size + margin * 2) * scale;
    canvas.width = total;
    canvas.height = total;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = opts.lightColor || "#ffffff";
    ctx.fillRect(0, 0, total, total);
    ctx.fillStyle = opts.darkColor || "#000000";
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          ctx.fillRect((c + margin) * scale, (r + margin) * scale, scale, scale);
        }
      }
    }
    return qr;
  }

  // -------------------------------------------------------------------------
  // Decoder: Adaptive Binarization (block min/max + 5x5 smoothing, jsQR-style)
  // -------------------------------------------------------------------------
  function binarize(rgba, width, height) {
    const gray = new Uint8Array(width * height);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
      // Composite semi-transparent pixels over white
      const a = rgba[p + 3] / 255;
      const r = rgba[p] * a + 255 * (1 - a);
      const g = rgba[p + 1] * a + 255 * (1 - a);
      const b = rgba[p + 2] * a + 255 * (1 - a);
      gray[i] = (r * 77 + g * 150 + b * 29) >> 8;
    }

    // Global Otsu threshold fallback for crisp high-contrast images
    const hist = new Uint32Array(256);
    let globalMin = 255, globalMax = 0;
    for (let i = 0; i < gray.length; i++) {
      const v = gray[i];
      hist[v]++;
      if (v < globalMin) globalMin = v;
      if (v > globalMax) globalMax = v;
    }
    let sum = 0;
    for (let t = 0; t < 256; t++) sum += t * hist[t];
    let sumB = 0, wB = 0, bestVar = -1, otsu = 128;
    const totalPx = gray.length;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (!wB) continue;
      const wF = totalPx - wB;
      if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const diff = mB - mF;
      const v = wB * wF * diff * diff;
      if (v > bestVar) {
        bestVar = v;
        otsu = t;
      }
    }

    const regionSize = 8;
    const horiz = Math.ceil(width / regionSize);
    const vert = Math.ceil(height / regionSize);
    const blackPoints = new Uint8Array(horiz * vert);

    for (let by = 0; by < vert; by++) {
      const y0 = by * regionSize;
      const y1 = Math.min(height, y0 + regionSize);
      for (let bx = 0; bx < horiz; bx++) {
        const x0 = bx * regionSize;
        const x1 = Math.min(width, x0 + regionSize);
        let mn = 255, mx = 0, s = 0, cnt = 0;
        for (let y = y0; y < y1; y++) {
          const row = y * width;
          for (let x = x0; x < x1; x++) {
            const v = gray[row + x];
            s += v;
            cnt++;
            if (v < mn) mn = v;
            if (v > mx) mx = v;
          }
        }
        let avg = s / Math.max(1, cnt);
        if (mx - mn <= 24) {
          avg = mn / 2;
          if (by > 0 && bx > 0) {
            const neighbor = (
              blackPoints[(by - 1) * horiz + bx] +
              2 * blackPoints[by * horiz + bx - 1] +
              blackPoints[(by - 1) * horiz + bx - 1]
            ) / 4;
            if (mn < neighbor) avg = neighbor;
          }
        }
        blackPoints[by * horiz + bx] = Math.round(avg);
      }
    }

    const binAdaptive = new Uint8Array(width * height);
    for (let by = 0; by < vert; by++) {
      const y0 = by * regionSize;
      const y1 = Math.min(height, y0 + regionSize);
      const ty0 = Math.max(0, by - 2);
      const ty1 = Math.min(vert - 1, by + 2);
      for (let bx = 0; bx < horiz; bx++) {
        const x0 = bx * regionSize;
        const x1 = Math.min(width, x0 + regionSize);
        const tx0 = Math.max(0, bx - 2);
        const tx1 = Math.min(horiz - 1, bx + 2);
        let s = 0, cnt = 0;
        for (let ty = ty0; ty <= ty1; ty++) {
          const rOff = ty * horiz;
          for (let tx = tx0; tx <= tx1; tx++) {
            s += blackPoints[rOff + tx];
            cnt++;
          }
        }
        const thresh = s / cnt;
        for (let y = y0; y < y1; y++) {
          const row = y * width;
          for (let x = x0; x < x1; x++) {
            binAdaptive[row + x] = gray[row + x] <= thresh ? 1 : 0;
          }
        }
      }
    }

    const binOtsu = new Uint8Array(width * height);
    if (globalMax - globalMin > 20) {
      for (let i = 0; i < totalPx; i++) binOtsu[i] = gray[i] <= otsu ? 1 : 0;
    }

    return { binAdaptive, binOtsu };
  }

  // -------------------------------------------------------------------------
  // Decoder: Finder Pattern Detection & Orientation
  // -------------------------------------------------------------------------
  function isFinderRatio(c) {
    const total = c[0] + c[1] + c[2] + c[3] + c[4];
    if (total < 7) return false;
    const mod = total / 7;
    const maxVar = mod * 0.55;
    return (
      Math.abs(c[0] - mod) < maxVar &&
      Math.abs(c[1] - mod) < maxVar &&
      Math.abs(c[2] - 3 * mod) < 3 * maxVar &&
      Math.abs(c[3] - mod) < maxVar &&
      Math.abs(c[4] - mod) < maxVar
    );
  }

  function isAlignmentRatio(c) {
    const total = c[0] + c[1] + c[2];
    if (total < 3) return false;
    const mod = total / 3;
    const maxVar = mod * 0.6;
    return (
      Math.abs(c[0] - mod) < maxVar &&
      Math.abs(c[1] - mod) < maxVar &&
      Math.abs(c[2] - mod) < maxVar
    );
  }

  function crossCheckAxis(bin, w, h, cx, cy, dx, dy, expectedTotal) {
    let x = Math.round(cx), y = Math.round(cy);
    if (x < 0 || y < 0 || x >= w || y >= h || bin[y * w + x] !== 1) return null;

    const c = [0, 0, 0, 0, 0];
    // Expand center dark outward (backward)
    let bx = x, by = y;
    while (bx >= 0 && by >= 0 && bx < w && by < h && bin[by * w + bx] === 1) { c[2]++; bx -= dx; by -= dy; }
    if (bx < 0 || by < 0 || bx >= w || by >= h) return null;
    while (bx >= 0 && by >= 0 && bx < w && by < h && bin[by * w + bx] === 0) { c[1]++; bx -= dx; by -= dy; }
    if (bx < 0 || by < 0 || bx >= w || by >= h) return null;
    while (bx >= 0 && by >= 0 && bx < w && by < h && bin[by * w + bx] === 1) { c[0]++; bx -= dx; by -= dy; }
    if (c[0] === 0) return null;

    // Expand forward
    let fx = x + dx, fy = y + dy;
    while (fx >= 0 && fy >= 0 && fx < w && fy < h && bin[fy * w + fx] === 1) { c[2]++; fx += dx; fy += dy; }
    if (fx < 0 || fy < 0 || fx >= w || fy >= h) return null;
    while (fx >= 0 && fy >= 0 && fx < w && fy < h && bin[fy * w + fx] === 0) { c[3]++; fx += dx; fy += dy; }
    if (fx < 0 || fy < 0 || fx >= w || fy >= h) return null;
    while (fx >= 0 && fy >= 0 && fx < w && fy < h && bin[fy * w + fx] === 1) { c[4]++; fx += dx; fy += dy; }
    if (c[4] === 0) return null;

    const total = c[0] + c[1] + c[2] + c[3] + c[4];
    if (expectedTotal && Math.abs(total - expectedTotal) > expectedTotal * 0.5) return null;
    if (!isFinderRatio(c)) return null;

    // Center along forward direction: fx - c[4] - c[3] - c[2]/2
    const endDist = c[4] + c[3] + c[2] / 2;
    return {
      x: fx - dx * endDist,
      y: fy - dy * endDist,
      mod: total / 7
    };
  }

  function findFinders(bin, w, h) {
    const centers = [];
    const skip = Math.max(1, Math.min(3, Math.floor(Math.min(w, h) / 140)));

    function register(cx, cy, mod) {
      for (const f of centers) {
        const dist = Math.hypot(f.x - cx, f.y - cy);
        if (dist < Math.max(f.mod, mod) * 3.5) {
          const t = f.count + 1;
          f.x = (f.x * f.count + cx) / t;
          f.y = (f.y * f.count + cy) / t;
          f.mod = (f.mod * f.count + mod) / t;
          f.count = t;
          return;
        }
      }
      centers.push({ x: cx, y: cy, mod, count: 1 });
    }

    for (let y = 0; y < h; y += skip) {
      const c = [0, 0, 0, 0, 0];
      let state = 0; // 0:B 1:W 2:B 3:W 4:B
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        if (bin[rowOff + x] === 1) {
          if (state === 1 || state === 3) state++;
          c[state]++;
        } else {
          if (state === 0 || state === 2) {
            state++;
            c[state]++;
          } else if (state === 4) {
            if (isFinderRatio(c)) {
              const total = c[0] + c[1] + c[2] + c[3] + c[4];
              const estX = x - c[4] - c[3] - c[2] / 2;
              const vc = crossCheckAxis(bin, w, h, estX, y, 0, 1, total);
              if (vc) {
                const hc = crossCheckAxis(bin, w, h, vc.x, vc.y, 1, 0, total);
                if (hc) {
                  const dc = crossCheckAxis(bin, w, h, hc.x, hc.y, 1, 1, total * 1.414);
                  if (dc || crossCheckAxis(bin, w, h, hc.x, hc.y, 1, -1, total * 1.414)) {
                    register(hc.x, hc.y, (hc.mod + vc.mod) / 2);
                  }
                }
              }
            }
            c[0] = c[2];
            c[1] = c[3];
            c[2] = c[4];
            c[3] = 1;
            c[4] = 0;
            state = 3;
          } else {
            c[state]++;
          }
        }
      }
      if (state === 4 && isFinderRatio(c)) {
        const total = c[0] + c[1] + c[2] + c[3] + c[4];
        const estX = w - c[4] - c[3] - c[2] / 2;
        const vc = crossCheckAxis(bin, w, h, estX, y, 0, 1, total);
        if (vc) {
          const hc = crossCheckAxis(bin, w, h, vc.x, vc.y, 1, 0, total);
          if (hc) register(hc.x, hc.y, (hc.mod + vc.mod) / 2);
        }
      }
    }

    centers.sort((a, b) => b.count - a.count);
    return centers;
  }

  function orderFinderTriple(a, b, c) {
    const dab = Math.hypot(a.x - b.x, a.y - b.y);
    const dbc = Math.hypot(b.x - c.x, b.y - c.y);
    const dca = Math.hypot(c.x - a.x, c.y - a.y);

    let tl, p1, p2;
    if (dbc >= dab && dbc >= dca) { tl = a; p1 = b; p2 = c; }
    else if (dca >= dab && dca >= dbc) { tl = b; p1 = a; p2 = c; }
    else { tl = c; p1 = a; p2 = b; }

    // Screen coords (y down): (TR - TL) x (BL - TL) > 0
    const cross = (p1.x - tl.x) * (p2.y - tl.y) - (p1.y - tl.y) * (p2.x - tl.x);
    return cross >= 0 ? { tl, tr: p1, bl: p2 } : { tl, tr: p2, bl: p1 };
  }

  function findAlignmentNear(bin, w, h, estX, estY, mod) {
    const radius = Math.max(4, Math.round(mod * 5));
    const maxR = radius;
    const minY = Math.max(0, Math.round(estY - maxR));
    const maxY = Math.min(h - 1, Math.round(estY + maxR));
    const minX = Math.max(0, Math.round(estX - maxR));
    const maxX = Math.min(w - 1, Math.round(estX + maxR));

    let best = null;
    let bestDist = Infinity;
    for (let y = minY; y <= maxY; y++) {
      const c = [0, 0, 0];
      let state = 0; // 0:W 1:B 2:W (actually look for B:W:B? No, alignment outer=B, ring=W, center=B! Wait: W:B:W inside outer B ring)
      const rowOff = y * w;
      for (let x = minX; x <= maxX; x++) {
        if (bin[rowOff + x] === 0) {
          if (state === 1) state = 2;
          if (state === 0 || state === 2) c[state]++;
        } else {
          if (state === 0) {
            if (c[0] > 0) { state = 1; c[1] = 1; }
          } else if (state === 1) {
            c[1]++;
          } else {
            if (isAlignmentRatio(c)) {
              const cx = x - c[2] - c[1] / 2;
              const estMod = (c[0] + c[1] + c[2]) / 3;
              if (estMod >= mod * 0.5 && estMod <= mod * 1.8) {
                // Cross-check vertically for W:B:W centered at (cx, y)
                const ix = Math.round(cx);
                let vc0 = 0, vc1 = 0, vc2 = 0;
                let vy = y;
                while (vy >= 0 && bin[vy * w + ix] === 1) { vc1++; vy--; }
                while (vy >= 0 && bin[vy * w + ix] === 0 && vc0 < estMod * 2.5) { vc0++; vy--; }
                let vy2 = y + 1;
                while (vy2 < h && bin[vy2 * w + ix] === 1) { vc1++; vy2++; }
                while (vy2 < h && bin[vy2 * w + ix] === 0 && vc2 < estMod * 2.5) { vc2++; vy2++; }
                if (vc0 > 0 && vc2 > 0 && isAlignmentRatio([vc0, vc1, vc2])) {
                  const cy = vy2 - vc2 - vc1 / 2;
                  const dist = Math.hypot(cx - estX, cy - estY);
                  if (dist < bestDist) {
                    bestDist = dist;
                    best = { x: cx, y: cy };
                  }
                }
              }
            }
            c[0] = c[2];
            c[1] = 1;
            c[2] = 0;
            state = 1;
          }
        }
      }
    }
    return best;
  }

  // Projective 3x3 homography from 4 point correspondences (Gaussian elimination)
  function solveHomography(src, dst) {
    // src & dst: [[x0,y0], [x1,y1], [x2,y2], [x3,y3]]
    const A = [];
    const b = [];
    for (let i = 0; i < 4; i++) {
      const [sx, sy] = src[i];
      const [dx, dy] = dst[i];
      A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
      b.push(dx);
      A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
      b.push(dy);
    }
    // Solve 8x8 A*h = b
    for (let col = 0; col < 8; col++) {
      let pivot = col;
      for (let row = col + 1; row < 8; row++) {
        if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) pivot = row;
      }
      if (Math.abs(A[pivot][col]) < 1e-10) return null;
      [A[col], A[pivot]] = [A[pivot], A[col]];
      [b[col], b[pivot]] = [b[pivot], b[col]];
      const diag = A[col][col];
      for (let j = col; j < 8; j++) A[col][j] /= diag;
      b[col] /= diag;
      for (let row = 0; row < 8; row++) {
        if (row === col) continue;
        const f = A[row][col];
        for (let j = col; j < 8; j++) A[row][j] -= f * A[col][j];
        b[row] -= f * b[col];
      }
    }
    return b; // [h0..h7], h8 = 1
  }

  function applyHomography(h, x, y) {
    const d = h[6] * x + h[7] * y + 1;
    return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d];
  }

  function sampleMatrix(bin, w, h, H, dim) {
    const mat = Array.from({ length: dim }, () => new Uint8Array(dim));
    for (let r = 0; r < dim; r++) {
      for (let c = 0; c < dim; c++) {
        const [px, py] = applyHomography(H, c + 0.5, r + 0.5);
        const ix = Math.round(px);
        const iy = Math.round(py);
        if (ix >= 0 && iy >= 0 && ix < w && iy < h) {
          mat[r][c] = bin[iy * w + ix];
        }
      }
    }
    return mat;
  }

  function readFormatInfo(mat, dim) {
    let f1 = 0;
    for (let i = 0; i <= 5; i++) f1 = (f1 << 1) | mat[8][i];
    f1 = (f1 << 1) | mat[8][7];
    f1 = (f1 << 1) | mat[8][8];
    f1 = (f1 << 1) | mat[7][8];
    for (let i = 5; i >= 0; i--) f1 = (f1 << 1) | mat[i][8];

    let f2 = 0;
    for (let i = 0; i < 7; i++) f2 = (f2 << 1) | mat[dim - 1 - i][8];
    for (let i = 0; i < 8; i++) f2 = (f2 << 1) | mat[8][dim - 8 + i];

    let best = null;
    let bestDist = Infinity;
    for (const cand of FORMAT_CANDIDATES) {
      const d1 = hamming(f1, cand.bits);
      const d2 = hamming(f2, cand.bits);
      const d = Math.min(d1, d2);
      if (d < bestDist) {
        bestDist = d;
        best = cand;
      }
    }
    return bestDist <= 3 ? best : null;
  }

  function readVersionInfo(mat, dim) {
    let v1 = 0;
    for (let i = 17; i >= 0; i--) {
      const r = Math.floor(i / 3);
      const c = dim - 11 + (i % 3);
      v1 = (v1 << 1) | mat[r][c];
    }
    let v2 = 0;
    for (let i = 17; i >= 0; i--) {
      const r = dim - 11 + (i % 3);
      const c = Math.floor(i / 3);
      v2 = (v2 << 1) | mat[r][c];
    }
    let best = null;
    let bestDist = Infinity;
    for (const cand of VERSION_CANDIDATES) {
      const d = Math.min(hamming(v1, cand.bits), hamming(v2, cand.bits));
      if (d < bestDist) {
        bestDist = d;
        best = cand.version;
      }
    }
    return bestDist <= 3 ? best : null;
  }

  const ALPHANUM = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

  function decodeSegments(dataBytes, version) {
    let bitPos = 0;
    const totalBits = dataBytes.length * 8;
    const readBits = (n) => {
      if (bitPos + n > totalBits) return null;
      let val = 0;
      for (let i = 0; i < n; i++) {
        const idx = bitPos++;
        val = (val << 1) | ((dataBytes[idx >> 3] >> (7 - (idx & 7))) & 1);
      }
      return val;
    };

    const chunks = [];
    while (totalBits - bitPos >= 4) {
      const mode = readBits(4);
      if (mode === 0 || mode === null) break;
      if (mode === 0b0111) {
        // ECI assignment: skip 8/16/24 bits
        const b1 = readBits(8);
        if (b1 === null) return null;
        if ((b1 & 0x80) === 0) continue;
        if ((b1 & 0xc0) === 0x80) { readBits(8); continue; }
        readBits(16);
        continue;
      }
      if (mode === 0b0100) {
        const countBits = version <= 9 ? 8 : 16;
        const len = readBits(countBits);
        if (len === null || bitPos + len * 8 > totalBits) return null;
        const buf = new Uint8Array(len);
        for (let i = 0; i < len; i++) buf[i] = readBits(8);
        chunks.push(utf8Decode(buf));
      } else if (mode === 0b0010) {
        const countBits = version <= 9 ? 9 : 11;
        const len = readBits(countBits);
        if (len === null) return null;
        let str = "";
        for (let i = 0; i < Math.floor(len / 2); i++) {
          const v = readBits(11);
          if (v === null) return null;
          str += ALPHANUM[Math.floor(v / 45)] + ALPHANUM[v % 45];
        }
        if (len % 2 === 1) {
          const v = readBits(6);
          if (v === null) return null;
          str += ALPHANUM[v];
        }
        chunks.push(str);
      } else if (mode === 0b0001) {
        const countBits = version <= 9 ? 10 : 12;
        const len = readBits(countBits);
        if (len === null) return null;
        let str = "";
        for (let i = 0; i < Math.floor(len / 3); i++) {
          const v = readBits(10);
          if (v === null) return null;
          str += String(v).padStart(3, "0");
        }
        const rem = len % 3;
        if (rem === 2) {
          const v = readBits(7);
          if (v === null) return null;
          str += String(v).padStart(2, "0");
        } else if (rem === 1) {
          const v = readBits(4);
          if (v === null) return null;
          str += String(v);
        }
        chunks.push(str);
      } else {
        return null;
      }
    }
    return chunks.length ? chunks.join("") : null;
  }

  function decodeMatrix(mat, dim) {
    let version = Math.round((dim - 17) / 4);
    if (version < 1 || version > 10) return null;
    if (version >= 7) {
      const rv = readVersionInfo(mat, dim);
      if (rv && rv >= 7 && rv <= 10 && 21 + 4 * (rv - 1) === dim) {
        version = rv;
      }
    }
    const fmt = readFormatInfo(mat, dim);
    if (!fmt) return null;

    const { isFunc } = buildFunctionMask(version);
    const unmasked = mat.map((row, r) => row.map((v, c) => (isFunc[r][c] ? v : (v ^ (maskFn(fmt.mask, r, c) ? 1 : 0)))));

    // Read raw codewords in zig-zag order
    const rawBits = [];
    let upward = true;
    for (let rightCol = dim - 1; rightCol >= 1; rightCol -= 2) {
      if (rightCol === 6) rightCol = 5;
      for (let step = 0; step < dim; step++) {
        const r = upward ? (dim - 1 - step) : step;
        for (let dc = 0; dc < 2; dc++) {
          const c = rightCol - dc;
          if (!isFunc[r][c]) rawBits.push(unmasked[r][c]);
        }
      }
      upward = !upward;
    }

    const blocks = expandBlocks(BLOCK_TABLES[fmt.ec][version]);
    const totalCW = blocks.reduce((s, b) => s + b.dataCW + b.ecCW, 0);
    if (Math.floor(rawBits.length / 8) < totalCW) return null;

    const rawBytes = new Uint8Array(totalCW);
    for (let i = 0; i < totalCW; i++) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | rawBits[i * 8 + j];
      rawBytes[i] = b;
    }

    // De-interleave blocks
    const maxDataLen = Math.max(...blocks.map(b => b.dataCW));
    const maxEcLen = Math.max(...blocks.map(b => b.ecCW));
    const blockBufs = blocks.map(b => new Uint8Array(b.dataCW + b.ecCW));
    let ptr = 0;
    for (let i = 0; i < maxDataLen; i++) {
      for (let bi = 0; bi < blocks.length; bi++) {
        if (i < blocks[bi].dataCW) blockBufs[bi][i] = rawBytes[ptr++];
      }
    }
    for (let i = 0; i < maxEcLen; i++) {
      for (let bi = 0; bi < blocks.length; bi++) {
        if (i < blocks[bi].ecCW) blockBufs[bi][blocks[bi].dataCW + i] = rawBytes[ptr++];
      }
    }

    // RS error correct each block
    const dataOut = [];
    for (let bi = 0; bi < blocks.length; bi++) {
      const corrected = rsDecodeBlock(blockBufs[bi], blocks[bi].ecCW);
      if (!corrected) return null;
      for (let i = 0; i < blocks[bi].dataCW; i++) dataOut.push(corrected[i]);
    }
    return decodeSegments(new Uint8Array(dataOut), version);
  }

  function tryDecodeBinary(bin, w, h) {
    const finders = findFinders(bin, w, h);
    if (finders.length < 3) return null;
    const maxCheck = Math.min(finders.length, 6);
    for (let i = 0; i < maxCheck - 2; i++) {
      for (let j = i + 1; j < maxCheck - 1; j++) {
        for (let k = j + 1; k < maxCheck; k++) {
          const { tl, tr, bl } = orderFinderTriple(finders[i], finders[j], finders[k]);
          const avgMod = (tl.mod + tr.mod + bl.mod) / 3;
          const dTop = Math.hypot(tr.x - tl.x, tr.y - tl.y);
          const dLeft = Math.hypot(bl.x - tl.x, bl.y - tl.y);
          if (avgMod < 0.8 || dTop < avgMod * 10 || dLeft < avgMod * 10) continue;
          const rawDim = Math.round(((dTop + dLeft) / 2) / avgMod) + 7;
          const baseV = Math.max(1, Math.min(10, Math.round((rawDim - 17) / 4)));
          const candVersions = [baseV];
          if (baseV - 1 >= 1) candVersions.push(baseV - 1);
          if (baseV + 1 <= 10) candVersions.push(baseV + 1);

          for (const v of candVersions) {
            const dim = 21 + 4 * (v - 1);
            const estBRx = tr.x + bl.x - tl.x;
            const estBRy = tr.y + bl.y - tl.y;

            // Try homography with detected bottom-right alignment pattern for V2+
            if (v >= 2) {
              const t = 3 / (dim - 7);
              const alignEstX = estBRx + (tl.x - estBRx) * t;
              const alignEstY = estBRy + (tl.y - estBRy) * t;
              const alignPt = findAlignmentNear(bin, w, h, alignEstX, alignEstY, avgMod);
              if (alignPt) {
                const H = solveHomography(
                  [[3.5, 3.5], [dim - 3.5, 3.5], [3.5, dim - 3.5], [dim - 6.5, dim - 6.5]],
                  [[tl.x, tl.y], [tr.x, tr.y], [bl.x, bl.y], [alignPt.x, alignPt.y]]
                );
                if (H) {
                  const res = decodeMatrix(sampleMatrix(bin, w, h, H, dim), dim);
                  if (res !== null) return res;
                }
              }
            }

            // Fallback: affine/parallelogram homography from the 3 finder patterns
            const H = solveHomography(
              [[3.5, 3.5], [dim - 3.5, 3.5], [3.5, dim - 3.5], [dim - 3.5, dim - 3.5]],
              [[tl.x, tl.y], [tr.x, tr.y], [bl.x, bl.y], [estBRx, estBRy]]
            );
            if (H) {
              const res = decodeMatrix(sampleMatrix(bin, w, h, H, dim), dim);
              if (res !== null) return res;
            }
          }
        }
      }
    }
    return null;
  }

  function decodeImageData(rgba, width, height) {
    if (!rgba || width < 21 || height < 21) return null;
    const { binAdaptive, binOtsu } = binarize(rgba, width, height);
    return tryDecodeBinary(binAdaptive, width, height) || tryDecodeBinary(binOtsu, width, height);
  }

  function decodeImageElement(img) {
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) return null;
    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const w = Math.max(1, Math.round(natW * scale));
    const h = Math.max(1, Math.round(natH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    return decodeImageData(data, w, h);
  }

  return { encode, toSvg, toCanvas, decodeImageData, decodeImageElement };
})();
