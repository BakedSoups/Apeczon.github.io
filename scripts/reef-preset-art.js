// Offline artwork generator. This file is never loaded by the portfolio.
window.generateReefPreset = function(seed) {
  const width = 1280, height = 640;
  const canvas = { width, height };
    const seabed = document.createElement('canvas');
    let bed = seabed.getContext('2d');
    const reefLayers = Array.from({ length: 3 }, () => document.createElement('canvas'));
    const seaweed = [];
    const anemones = [];
    const rockEels = [];
    const caustics = document.createElement('canvas');
    let shallowMask = new Path2D();

    // One seed per page load: fresh terrain on refresh, stable contours on resize.
    const terrainSeed = seed >>> 0;
    function seededRandom(initialSeed) {
      let state = initialSeed;
      return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
      };
    }
    const permutation = (() => {
      const random = seededRandom(terrainSeed);
      const values = Array.from({ length: 256 }, (_, i) => i);
      for (let i = 255; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [values[i], values[j]] = [values[j], values[i]];
      }
      return [...values, ...values];
    })();
    function perlin(x, y) {
      const ix = Math.floor(x), iy = Math.floor(y);
      const fx = x - ix, fy = y - iy;
      const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
      const mix = (a, b, t) => a + (b - a) * t;
      const gradient = (hash, dx, dy) => {
        switch (hash & 7) {
          case 0: return dx;
          case 1: return -dx;
          case 2: return dy;
          case 3: return -dy;
          case 4: return (dx + dy) * Math.SQRT1_2;
          case 5: return (dx - dy) * Math.SQRT1_2;
          case 6: return (-dx + dy) * Math.SQRT1_2;
          default: return (-dx - dy) * Math.SQRT1_2;
        }
      };
      const hash = (xx, yy) => permutation[permutation[xx & 255] + (yy & 255)];
      return mix(
        mix(gradient(hash(ix, iy), fx, fy), gradient(hash(ix + 1, iy), fx - 1, fy), fade(fx)),
        mix(gradient(hash(ix, iy + 1), fx, fy - 1), gradient(hash(ix + 1, iy + 1), fx - 1, fy - 1), fade(fx)),
        fade(fy),
      );
    }
    function terrainHeight(x, y) {
      // A true 2D height field: shelves can form anywhere, including isolated islands.
      const warpX = perlin(x * 2.1 + 7.3, y * 2.1 + 4.9) * 0.45;
      const warpY = perlin(x * 2.1 + 31.7, y * 2.1 + 19.3) * 0.45;
      return perlin(x * 3.6 + warpX + 11.3, y * 3 + warpY + 8.7)
        + perlin(x * 8.2 + 47.1, y * 7.2 + 3.7) * 0.25
        + perlin(x * 17.3 + 1.7, y * 15.6 + 28.9) * 0.075;
    }
    const reefThresholds = [0.17, 0.025, -0.12];

    function terrainPaths(grid, threshold) {
      const fill = new Path2D(), rim = new Path2D();
      const edges = new Map();
      const key = point => `${point.x.toFixed(4)},${point.y.toFixed(4)}`;
      function addEdge(a, b) {
        const start = key(a), end = key(b);
        if (start === end) return;
        const reverse = `${end}>${start}`;
        if (edges.has(reverse)) edges.delete(reverse);
        else edges.set(`${start}>${end}`, { a, b, start, end });
      }
      // Clip each grid triangle to its elevation contour, producing smooth nested shelves.
      function triangle(points) {
        const polygon = [], crossings = [];
        for (let i = 0; i < 3; i++) {
          const a = points[i], b = points[(i + 1) % 3];
          const insideA = a.z >= threshold, insideB = b.z >= threshold;
          if (insideA) polygon.push(a);
          if (insideA !== insideB) {
            const t = (threshold - a.z) / (b.z - a.z);
            const point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
            polygon.push(point);
            crossings.push(point);
          }
        }
        if (polygon.length >= 3) {
          for (let i = 0; i < polygon.length; i++) addEdge(polygon[i], polygon[(i + 1) % polygon.length]);
        }
        if (crossings.length === 2) {
          rim.moveTo(crossings[0].x, crossings[0].y);
          rim.lineTo(crossings[1].x, crossings[1].y);
        }
      }
      for (let y = 0; y < grid.length - 1; y++) {
        for (let x = 0; x < grid[y].length - 1; x++) {
          const a = grid[y][x], b = grid[y][x + 1], c = grid[y + 1][x + 1], d = grid[y + 1][x];
          triangle([a, b, c]);
          triangle([a, c, d]);
        }
      }
      // Cancel shared triangle edges and stitch only the exterior contours.
      // This avoids rasterizing tens of thousands of overlapping subpaths.
      const outgoing = new Map();
      for (const edge of edges.values()) {
        if (!outgoing.has(edge.start)) outgoing.set(edge.start, []);
        outgoing.get(edge.start).push(edge);
      }
      for (const first of edges.values()) {
        if (first.used) continue;
        fill.moveTo(first.a.x, first.a.y);
        let edge = first;
        while (edge && !edge.used) {
          edge.used = true;
          fill.lineTo(edge.b.x, edge.b.y);
          if (edge.end === first.start) break;
          edge = outgoing.get(edge.end)?.find(candidate => !candidate.used);
        }
        fill.closePath();
      }
      return { fill, rim };
    }

    function buildCaustics(ratio) {
      caustics.width = canvas.width;
      caustics.height = canvas.height;
      const light = caustics.getContext('2d');
      light.setTransform(ratio, 0, 0, ratio, 0, 0);
      const network = new Path2D();
      const radius = 29, rowHeight = Math.sqrt(3) * radius;
      // Distort a shared network into soft, irregular refracted-light cells.
      const warp = (x, y) => ({
        x: x + perlin(x / 65 + 3.4, y / 65 + 5.7) * 65,
        y: y + perlin(x / 65 + 14.6, y / 65 + 31.2) * 65,
      });
      for (let col = -1; col < width / (radius * 1.5) + 1; col++) {
        for (let row = -1; row < height / rowHeight + 1; row++) {
          const cx = col * radius * 1.5, cy = (row + (col & 1) * 0.5) * rowHeight;
          const points = Array.from({ length: 6 }, (_, i) => {
            const angle = i * Math.PI / 3;
            return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
          });
          const start = warp(points[0].x, points[0].y);
          network.moveTo(start.x, start.y);
          for (let i = 0; i < 6; i++) {
            const a = points[i], b = points[(i + 1) % 6];
            // Sample the whole edge through the Perlin field, not just its corners.
            for (let sample = 1; sample <= 12; sample++) {
              const t = sample / 12;
              const point = warp(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
              network.lineTo(point.x, point.y);
            }
          }
        }
      }
      light.strokeStyle = '#d1fff51a';
      light.lineWidth = 5;
      light.stroke(network);
      light.strokeStyle = '#ecfff94a';
      light.lineWidth = 0.85;
      light.stroke(network);
      // Bake the shallow-water mask once instead of clipping thousands of polygons per frame.
      light.globalCompositeOperation = 'destination-in';
      light.fillStyle = '#fff';
      light.fill(shallowMask);
      light.globalCompositeOperation = 'source-over';
    }

    // Cache the detailed seabed on resize; only kelp and swimmers move per frame.
    function buildSeabed(ratio) {
      bed = seabed.getContext('2d');
      seabed.width = canvas.width;
      seabed.height = canvas.height;
      bed.setTransform(ratio, 0, 0, ratio, 0, 0);
      const random = seededRandom(terrainSeed ^ 0x9e3779b9);
      const water = bed.createLinearGradient(0, 0, width, height);
      water.addColorStop(0, '#061c25');
      water.addColorStop(0.5, '#092c36');
      water.addColorStop(1, '#061321');
      bed.fillStyle = water;
      bed.fillRect(0, 0, width, height);
      seaweed.length = 0;
      anemones.length = 0;
      rockEels.length = 0;
      const columns = Math.ceil(width / 4), rows = Math.ceil(height / 4);
      const grid = Array.from({ length: rows + 1 }, (_, row) =>
        Array.from({ length: columns + 1 }, (_, col) => ({
          x: col / columns * width, y: row / rows * height,
          z: terrainHeight(col / columns, row / rows),
        })));
      function rock(x, y, radius) {
        const vertices = Array.from({length: 8}, (_, i) => {
          const a = i / 8 * Math.PI * 2;
          const r = radius * (0.7 + random() * 0.4);
          return [x + Math.cos(a) * r, y + Math.sin(a) * r * 0.7];
        });
        bed.save();
        bed.shadowColor = '#020d17';
        bed.shadowBlur = radius * 0.35;
        bed.shadowOffsetX = radius * 0.2;
        bed.shadowOffsetY = radius * 0.3;
        bed.beginPath();
        vertices.forEach(([px, py], i) => i ? bed.lineTo(px, py) : bed.moveTo(px, py));
        bed.closePath();
        const face = bed.createLinearGradient(x - radius, y - radius, x + radius, y + radius);
        face.addColorStop(0, '#365452');
        face.addColorStop(0.45, '#254442');
        face.addColorStop(1, '#102e35');
        bed.fillStyle = face;
        bed.fill();
        bed.shadowColor = 'transparent';
        bed.strokeStyle = '#52736b44';
        bed.stroke();
        bed.beginPath();
        bed.moveTo(vertices[1][0], vertices[1][1]);
        bed.lineTo(x + radius * 0.1, y - radius * 0.1);
        bed.lineTo(vertices[5][0], vertices[5][1]);
        bed.strokeStyle = '#051a2344';
        bed.stroke();
        bed.restore();
      }
      for (let depth = 2; depth >= 0; depth--) {
        const layerCanvas = reefLayers[depth];
        layerCanvas.width = canvas.width;
        layerCanvas.height = canvas.height;
        bed = layerCanvas.getContext('2d');
        bed.setTransform(ratio, 0, 0, ratio, 0, 0);
        const opacity = [1, 0.62, 0.34][depth];
        const scale = 1 - depth * 0.18;
        bed.save();
        bed.globalAlpha = opacity;
        for (let lip = 3; lip >= 0; lip--) {
          const paths = terrainPaths(grid, reefThresholds[depth] - lip * 0.012);
          bed.fillStyle = lip === 0 ? ['#163c40', '#102e36', '#0a202e'][depth] : '#051521';
          bed.fill(paths.fill);
          bed.strokeStyle = lip === 0 && depth === 0 ? '#b5ded95c' : ['#648f8133', '#4d79852b', '#3a577b22'][depth];
          bed.lineWidth = lip === 0 && depth === 0 ? 1.1 : 0.7;
          bed.stroke(paths.rim);
          if (depth === 0 && lip === 0) shallowMask = paths.fill;
        }
        for (let i = 0; i < Math.min(110, width / 12); i++) {
          let x, y, found = false;
          for (let attempt = 0; attempt < 50; attempt++) {
            x = random() * width;
            y = random() * height;
            const elevation = terrainHeight(x / width, y / height);
            if (elevation >= reefThresholds[depth] && (depth === 0 || elevation < reefThresholds[depth - 1] - 0.015)) {
              found = true;
              break;
            }
          }
          if (!found) continue;
          const radius = (6 + random() * 22) * scale;
          const hasEel = i % 38 === 7 && radius > 10;
          // Keep eel shelters, but leave more open seabed between other rocks.
          if (i % 8 < 2 || hasEel) rock(x, y, radius);
          if (hasEel) {
            const angle = random() * Math.PI * 2;
            rockEels.push({ x: x + Math.cos(angle) * radius * 0.65,
              y: y + Math.sin(angle) * radius * 0.5, angle, depth,
              size: 4 * scale, phase: random() * Math.PI * 2,
              cycle: 9 + random() * 5 });
          }
          if (i % 11 === 0) seaweed.push({ x, y, depth, opacity,
            radius: (12 + random() * 18) * scale, phase: random() * Math.PI * 2 });
          if (i % 33 === 3) anemones.push({ x, y, depth, opacity,
            radius: (10 + random() * 8) * scale, phase: random() * Math.PI * 2 });
        }
        // Blue water over each lower terrace makes its rock faces recede.
        if (depth > 0) {
          bed.globalCompositeOperation = 'source-atop';
          bed.fillStyle = depth === 2 ? '#07182b26' : '#0b25351a';
          bed.fillRect(0, 0, width, height);
        }
        bed.restore();
      }
      buildCaustics(ratio);
      bed = seabed.getContext('2d');
      for (let i = 0; i < 1600; i++) {
        bed.fillStyle = random() < 0.5 ? '#82b8a908' : '#010d1818';
        bed.fillRect(random() * width, random() * height, 1 + random() * 2, 1);
      }
      const shade = bed.createLinearGradient(0, 0, width, 0);
      shade.addColorStop(0, 'rgba(2, 7, 15, 0.65)');
      shade.addColorStop(0.6, 'rgba(2, 7, 15, 0.2)');
      shade.addColorStop(1, 'rgba(2, 7, 15, 0.1)');
      bed.fillStyle = shade;
      bed.fillRect(0, 0, width, height);
    }


  buildSeabed(1);
  return {
    metadata: { width, height, seed, seaweed, anemones, rockEels },
    images: [seabed, ...reefLayers, caustics].map(image => image.toDataURL('image/webp', 0.9)),
  };
};
