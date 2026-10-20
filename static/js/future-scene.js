const root = document.getElementById('future-scene');

if (root) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (ctx) {
    root.appendChild(canvas);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const birds = [];
    const whales = [];
    const food = [];
    let seabed = null, reefLayers = [], caustics = null, presetMetadata = null;
    const seaweed = [], anemones = [], rockEels = [];
    const presetId = String(Math.floor(Math.random() * 100)).padStart(3, '0');
    function placePresetDetails() {
      if (!presetMetadata) return;
      const sx = width / presetMetadata.width, sy = height / presetMetadata.height;
      const sizeScale = Math.min(1.2, Math.max(0.6, Math.min(sx, sy)));
      for (const [target, source] of [[seaweed, presetMetadata.seaweed], [anemones, presetMetadata.anemones], [rockEels, presetMetadata.rockEels]]) {
        target.length = 0;
        source.forEach((item, index) => target.push({ ...item, glowing: source === presetMetadata.anemones && index % 3 === 0, x: item.x * sx, y: item.y * sy,
          radius: item.radius * sizeScale, size: item.size * sizeScale }));
      }
    }
    async function loadPreset() {
      const base = `/static/reef-presets/${presetId}`;
      const response = await fetch(`${base}.json`);
      if (!response.ok) throw new Error('Reef preset unavailable');
      const metadata = await response.json();
      const images = await Promise.all(['bed', 'shallow', 'middle', 'deep', 'light'].map(async name => {
        const image = new Image();
        image.src = `${base}-${name}.webp`;
        await image.decode();
        return image;
      }));
      if (destroyed) return;
      presetMetadata = metadata;
      [seabed, ...reefLayers] = images.slice(0, 4);
      caustics = images[4];
      placePresetDetails();
      draw();
    }

    const dragon = { x: 0, y: 0, angle: 0, length: 300, nodes: [], trail: [],
      parasites: Array.from({ length: 9 }, (_, i) => ({ node: 3 + i * 2, cooldown: 0 })) };
    dragon.phase = 0;
    const dragons = [dragon, { ...dragon, phase: Math.PI, nodes: [], trail: [],
      parasites: Array.from({ length: 9 }, (_, i) => ({ node: 3 + i * 2, cooldown: 0 })) }];
    function updateDragon(dt, dragon = dragons[0]) {
      dragon.length = Math.min(dragon.phase ? 340 : 390, width * (dragon.phase ? 0.63 : 0.72));
      if (!dragon.trail.length) {
        dragon.x = width * (dragon.phase ? 0.3 : 0.55);
        dragon.y = height * (dragon.phase ? 0.67 : 0.5);
        dragon.angle = dragon.phase ? -0.7 : 0.35;
        for (let distance = 0; distance <= dragon.length + 40; distance += 2) {
          dragon.trail.push({ x: dragon.x - Math.cos(dragon.angle) * distance,
            y: dragon.y - Math.sin(dragon.angle) * distance });
        }
      }
      if (dt > 0) {
        const guided = inMouseCircle(dragon, 16) || dragon.nodes.some(node => inMouseCircle(node, 10));
        const goalX = guided ? pointer.x : width * (0.5 + Math.cos(elapsed * 0.075 + dragon.phase) * 0.25);
        const goalY = guided ? pointer.y : height * (0.5 + Math.sin(elapsed * 0.095 + dragon.phase) * 0.25);
        const desired = Math.atan2(goalY - dragon.y, goalX - dragon.x);
        const turn = Math.atan2(Math.sin(desired - dragon.angle), Math.cos(desired - dragon.angle));
        const previousAngle = dragon.angle;
        // Steering changes heading gradually, and only while advancing.
        const maxTurn = (guided ? 0.85 : 0.38) * dt;
        dragon.angle += Math.max(-maxTurn, Math.min(maxTurn, turn));
        const travelAngle = (previousAngle + dragon.angle) * 0.5;
        const speed = guided ? Math.max(12, Math.min(36, Math.hypot(goalX - dragon.x, goalY - dragon.y))) : Math.max(15, Math.min(28, width * 0.035));
        dragon.x += Math.cos(travelAngle) * speed * dt;
        dragon.y += Math.sin(travelAngle) * speed * dt;
        const latest = dragon.trail[0];
        if (Math.hypot(dragon.x - latest.x, dragon.y - latest.y) >= 1) {
          dragon.trail.unshift({ x: dragon.x, y: dragon.y });
        }
      }
      // Resample the actual head trail by distance; a turn reaches the tail later.
      const path = [{ x: dragon.x, y: dragon.y }, ...dragon.trail];
      let segment = 0, traversed = 0;
      const nodes = [];
      for (let i = 0; i < 25; i++) {
        const t = i / 24, distance = t * dragon.length;
        while (segment < path.length - 2) {
          const span = Math.hypot(path[segment + 1].x - path[segment].x, path[segment + 1].y - path[segment].y);
          if (traversed + span >= distance && span > 0) break;
          traversed += span;
          segment++;
        }
        const a = path[segment], b = path[segment + 1];
        const span = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const blend = Math.max(0, Math.min(1, (distance - traversed) / span));
        const heading = i === 0 ? dragon.angle : Math.atan2(a.y - b.y, a.x - b.x);
        const flex = Math.sin(elapsed * 1.4 - t * 7) * t * t * dragon.length * 0.012;
        const x = a.x + (b.x - a.x) * blend - Math.sin(heading) * flex;
        const y = a.y + (b.y - a.y) * blend + Math.cos(heading) * flex;
        const dx = x - dragon.x, dy = y - dragon.y;
        nodes.push({ x, y, t, localAngle: heading - dragon.angle,
          localX: dx * Math.cos(dragon.angle) + dy * Math.sin(dragon.angle),
          localY: -dx * Math.sin(dragon.angle) + dy * Math.cos(dragon.angle) });
      }
      dragon.nodes = nodes;
      // Retain just enough history for the full body, independent of frame rate.
      dragon.trail.length = Math.min(dragon.trail.length, segment + 12);
      for (const parasite of dragon.parasites) parasite.cooldown = Math.max(0, parasite.cooldown - dt);
    }
    function cleanDragon(dragon = dragons[0]) {
      for (const parasite of dragon.parasites) {
        if (parasite.cooldown > 0) continue;
        const spot = dragon.nodes[parasite.node];
        const cleaner = birds.find(bird => bird.hidden <= 0 && Math.hypot(bird.x - spot.x, bird.y - spot.y) < 13);
        if (cleaner) {
          parasite.cooldown = 18 + Math.random() * 18;
          nourish(cleaner);
        }
      }
    }
    function drawDragon(dragon) {
      ctx.save();
      ctx.translate(dragon.x, dragon.y);
      ctx.rotate(dragon.angle);
      const unit = dragon.length / 300;
      ctx.globalAlpha = 0.85;
      // Paired translucent fins, a winding body, and a crowned head, all seen from above.
      ctx.fillStyle = '#609f9b55';
      ctx.strokeStyle = '#9ad2b666';
      ctx.lineWidth = 1;
      for (const index of [5, 12, 19]) {
        const joint = dragon.nodes[index];
        ctx.save();
        ctx.translate(joint.localX, joint.localY);
        ctx.rotate(joint.localAngle);
        const node = { localX: 0, localY: 0 };
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(node.localX + 10 * unit, node.localY);
          ctx.quadraticCurveTo(node.localX - 10 * unit, node.localY + side * 53 * unit,
            node.localX - 32 * unit, node.localY + side * 29 * unit);
          ctx.quadraticCurveTo(node.localX - 9 * unit, node.localY + side * 14 * unit, node.localX - 25 * unit, node.localY);
          ctx.fill(); ctx.stroke();
        }
        ctx.restore();
      }
      ctx.fillStyle = dragon.phase ? '#646986' : '#426d70';
      ctx.beginPath();
      for (const side of [-1, 1]) {
        for (let i = 0; i < 25; i++) {
          const node = dragon.nodes[side < 0 ? i : 24 - i];
          const girth = (3 + 15 * Math.pow(1 - node.t, 0.8)) * unit;
          const x = node.localX - Math.sin(node.localAngle) * side * girth;
          const y = node.localY + Math.cos(node.localAngle) * side * girth;
          if (side < 0 && i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#99c5aa66';
      ctx.lineWidth = 1.2;
      for (let i = 3; i < 23; i++) {
        const node = dragon.nodes[i];
        const girth = (3 + 15 * Math.pow(1 - node.t, 0.8)) * unit;
        ctx.save();
        ctx.translate(node.localX, node.localY);
        ctx.rotate(node.localAngle);
        ctx.beginPath();
        ctx.moveTo(3 * unit, -girth * 0.7);
        ctx.quadraticCurveTo(-7 * unit, 0, 3 * unit, girth * 0.7);
        ctx.stroke();
        ctx.restore();
      }
      const head = dragon.nodes[0];
      ctx.fillStyle = dragon.phase ? '#9291af' : '#65908a';
      ctx.beginPath();
      ctx.ellipse(head.localX + 5 * unit, head.localY, 24 * unit, 16 * unit, 0, 0, Math.PI * 2);
      ctx.fill();
      for (const side of [-1, 1]) {
        ctx.strokeStyle = '#a9c6ac'; ctx.lineWidth = 3 * unit;
        ctx.beginPath();
        ctx.moveTo(head.localX, side * 11 * unit);
        ctx.quadraticCurveTo(head.localX - 13 * unit, side * 30 * unit, head.localX - 33 * unit, side * 24 * unit);
        ctx.stroke();
        ctx.fillStyle = '#e2d69b';
        ctx.beginPath();ctx.arc(head.localX + 15 * unit, side * 8 * unit, 2 * unit, 0, Math.PI * 2);ctx.fill();
        ctx.strokeStyle = '#b2c9b588';ctx.lineWidth = unit;
        ctx.beginPath();ctx.moveTo(head.localX + 24 * unit, side * 5 * unit);
        ctx.quadraticCurveTo(head.localX + 47 * unit, side * 24 * unit, head.localX + 49 * unit, side * 8 * unit);ctx.stroke();
      }
      ctx.fillStyle = '#d3ba80';
      for (const parasite of dragon.parasites) {
        if (parasite.cooldown > 0) continue;
        const node = dragon.nodes[parasite.node];
        ctx.beginPath();ctx.arc(node.localX, node.localY, 2.1 * unit, 0, Math.PI * 2);ctx.fill();
      }
      ctx.restore();
    }

    const turtle = { x: 0, y: 0, angle: -0.3, ready: false };
    function updateTurtle(dt) {
      const guided = inMouseCircle(turtle, 22);
      const goalX = guided ? pointer.x : width * (0.5 + Math.cos(elapsed * 0.04 + 2) * 0.3);
      const goalY = guided ? pointer.y : height * (0.5 + Math.sin(elapsed * 0.055 + 1) * 0.27);
      const desired = Math.atan2(goalY - turtle.y, goalX - turtle.x);
      const turn = Math.atan2(Math.sin(desired - turtle.angle), Math.cos(desired - turtle.angle));
      const rate = guided ? 1.8 : 0.55;
      turtle.angle += Math.max(-rate * dt, Math.min(rate * dt, turn));
      const speed = guided ? Math.max(5, Math.min(42, Math.hypot(goalX - turtle.x, goalY - turtle.y))) : 17;
      turtle.x += Math.cos(turtle.angle) * speed * dt;
      turtle.y += Math.sin(turtle.angle) * speed * dt;
    }
    function drawTurtle() {
      ctx.save();ctx.translate(turtle.x, turtle.y);ctx.rotate(turtle.angle);
      ctx.globalAlpha = 0.88;
      const paddle = Math.sin(elapsed * 1.9) * 0.23;
      ctx.fillStyle = '#82a28e';
      for (const side of [-1, 1]) for (const front of [true, false]) {
        ctx.save();ctx.translate(front ? 10 : -18, side * 12);ctx.rotate(side * (front ? paddle : -paddle));
        ctx.beginPath();ctx.moveTo(5,0);
        ctx.quadraticCurveTo(front ? 8 : -12, side * (front ? 36 : 20), front ? -18 : -23, side * (front ? 25 : 12));
        ctx.quadraticCurveTo(-12,side * 6,-4,0);ctx.fill();ctx.restore();
      }
      ctx.beginPath();ctx.ellipse(30,0,10,7,0,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='#12272d';
      for(const side of [-1,1]) {ctx.beginPath();ctx.arc(34,side*4,1.4,0,Math.PI*2);ctx.fill();}
      ctx.fillStyle='#416d60';ctx.strokeStyle='#a5ba8d';ctx.lineWidth=1.5;
      ctx.beginPath();ctx.ellipse(0,0,29,21,0,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.save();ctx.clip();ctx.strokeStyle='#adc09388';ctx.lineWidth=1;
      for(let i=-1;i<=1;i++) {
        const x=i*15;ctx.beginPath();ctx.moveTo(x-8,0);ctx.lineTo(x-4,-9);ctx.lineTo(x+5,-9);
        ctx.lineTo(x+10,0);ctx.lineTo(x+5,9);ctx.lineTo(x-4,9);ctx.closePath();ctx.stroke();
        for(const side of [-1,1]) {ctx.beginPath();ctx.moveTo(x+2,side*9);ctx.lineTo(x+5,side*23);ctx.stroke();}
      }
      ctx.restore();ctx.restore();
    }

    function drawSeaweed(depth) {
      ctx.save();
      for (const plant of seaweed) {
        if (plant.depth !== depth) continue;
        const current = Math.sin(elapsed * 0.9 + plant.x / 220 + plant.y / 170) * plant.radius * 0.24;
        ctx.globalAlpha = plant.opacity;
        ctx.strokeStyle = ['#468b7466', '#37746d66', '#30546566'][plant.depth];
        ctx.lineWidth = 1.5;
        // Radial fronds spread across the seabed, viewed directly from above.
        for (let arm = 0; arm < 6; arm++) {
          const angle = arm * Math.PI / 3 + plant.phase;
          const sway = Math.sin(elapsed * 0.7 + plant.phase + arm) * 0.18;
          const tipX = plant.x + Math.cos(angle + sway) * plant.radius + current;
          const tipY = plant.y + Math.sin(angle + sway) * plant.radius;
          ctx.beginPath();
          ctx.moveTo(plant.x, plant.y);
          ctx.quadraticCurveTo(plant.x + Math.cos(angle - 0.45) * plant.radius * 0.65 + current * 0.4,
            plant.y + Math.sin(angle - 0.45) * plant.radius * 0.65, tipX, tipY);
          ctx.stroke();
          for (const t of [0.45, 0.7]) {
            const x = plant.x + (tipX - plant.x) * t;
            const y = plant.y + (tipY - plant.y) * t;
            ctx.beginPath();
            ctx.moveTo(x + Math.cos(angle - 0.8) * 5, y + Math.sin(angle - 0.8) * 5);
            ctx.lineTo(x, y);
            ctx.lineTo(x + Math.cos(angle + 0.8) * 5, y + Math.sin(angle + 0.8) * 5);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }
    const anemoneGlow = document.createElement('canvas');
    anemoneGlow.width = anemoneGlow.height = 96;
    const glowContext = anemoneGlow.getContext('2d');
    const glow = glowContext.createRadialGradient(48, 48, 0, 48, 48, 48);
    glow.addColorStop(0, '#9effdf88'); glow.addColorStop(0.3, '#5adbd84d'); glow.addColorStop(1, '#5adbd800');
    glowContext.fillStyle = glow; glowContext.fillRect(0, 0, 96, 96);
    function drawAnemones(depth) {
      ctx.save();
      for (const animal of anemones) {
        if (animal.depth !== depth) continue;
        const current = Math.sin(elapsed * 0.9 + animal.x / 220 + animal.y / 170) * animal.radius * 0.2;
        if (animal.glowing) {
          ctx.save();
          ctx.globalAlpha = (0.48 + Math.sin(elapsed * 0.8 + animal.phase) * 0.1) * animal.opacity;
          const halo = animal.radius * 3.3;
          ctx.drawImage(anemoneGlow, animal.x - halo, animal.y - halo, halo * 2, halo * 2);
          ctx.restore();
        }
        ctx.globalAlpha = animal.opacity * 0.8;
        ctx.lineCap = 'round';
        // A disc of tentacles seen from above, with a small central mouth.
        for (let arm = 0; arm < 18; arm++) {
          const angle = arm / 18 * Math.PI * 2 + animal.phase;
          const sway = Math.sin(elapsed * 1.1 + animal.phase + arm * 0.8) * 0.22;
          const radius = animal.radius * (0.78 + Math.sin(arm * 4.3) * 0.22);
          ctx.strokeStyle = animal.glowing ? '#9fe9cf' : animal.depth === 0 ? '#b29ca6' : animal.depth === 1 ? '#718da6' : '#4a6589';
          ctx.lineWidth = animal.depth === 0 ? 2.2 : 1.5;
          ctx.beginPath();
          ctx.moveTo(animal.x + Math.cos(angle) * 3, animal.y + Math.sin(angle) * 3);
          ctx.quadraticCurveTo(animal.x + Math.cos(angle - sway) * radius * 0.6 + current * 0.4,
            animal.y + Math.sin(angle - sway) * radius * 0.6,
            animal.x + Math.cos(angle + sway) * radius + current, animal.y + Math.sin(angle + sway) * radius);
          ctx.stroke();
        }
        ctx.fillStyle = '#203640';
        ctx.beginPath();
        ctx.arc(animal.x, animal.y, animal.radius * 0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0c1b2b';
        ctx.beginPath();
        ctx.ellipse(animal.x, animal.y, animal.radius * 0.1, animal.radius * 0.17, animal.phase, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    function drawEel(bird) {
      const length = bird.size * 11;
      const wave = t => Math.sin(elapsed * 4.5 - t * 8 + bird.phase) * t * t * bird.size * 1.8;
      ctx.beginPath();
      for (const side of [-1, 1]) {
        for (let i = 0; i <= 22; i++) {
          const t = side < 0 ? i / 22 : 1 - i / 22;
          const girth = bird.size * (0.55 * Math.pow(1 - t, 0.7) + 0.04);
          const x = bird.size * 0.5 - t * length;
          const y = wave(t) + side * girth;
          if (side < 0 && i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#b0c6a877';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      for (let i = 0; i <= 22; i++) {
        const t = i / 22;
        const x = bird.size * 0.3 - t * length;
        if (i === 0) ctx.moveTo(x, wave(t)); else ctx.lineTo(x, wave(t));
      }
      ctx.stroke();
      ctx.fillStyle = '#101c29';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(0, side * bird.size * 0.32, 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function drawRockEels(depth) {
      for (const eel of rockEels) {
        if (eel.depth !== depth) continue;
        // A quiet pause in the crevice, then a slow peek and retreat.
        const cycle = (elapsed / eel.cycle + eel.phase / (Math.PI * 2)) % 1;
        const idlePeek = cycle < 0.3 ? 0 : Math.pow(Math.sin((cycle - 0.3) / 0.7 * Math.PI), 2);
        const peek = idlePeek + (1 - idlePeek) * (eel.interest || 0);
        ctx.save();
        ctx.translate(eel.x, eel.y);
        ctx.rotate(eel.lookAngle ?? eel.angle);
        ctx.globalAlpha = [0.8, 0.5, 0.3][depth];
        ctx.fillStyle = '#05131d';
        ctx.beginPath();
        ctx.ellipse(0, 0, 3, eel.size * 0.9, 0, 0, Math.PI * 2);
        ctx.fill();
        if (peek > 0.015) {
          // Clip the body at its rock opening so the tail stays hidden inside.
          ctx.beginPath();
          ctx.rect(0, -40, 80, 80);
          ctx.clip();
          ctx.translate(peek * eel.size * 7 - eel.size, 0);
          ctx.fillStyle = ['#93b49c', '#648d91', '#4e6488'][depth];
          drawEel(eel);
        }
        ctx.restore();
      }
    }

    const feedStatus = document.getElementById('fish-feed-status');
    let births = 0;
    const populationLimit = () => width < 600 ? 90 : 180;
    function feedFish(x, y) {
      if (food.length >= 48) return;
      for (let i = 0; i < 12 && food.length < 48; i++) {
        food.push({ x: Math.max(12, Math.min(width - 12, x + (Math.random() - 0.5) * 44)),
          y: Math.max(12, Math.min(height - 12, y + (Math.random() - 0.5) * 44)), life: 25 });
      }
      if (feedStatus) feedStatus.textContent = 'Dinner is served!';
      // Reduced motion keeps swimming still, but feeding remains usable.
      if (motion.matches) {
        for (const pellet of food) {
          const fish = birds.filter(bird => bird.hidden <= 0).sort((a, b) =>
            Math.hypot(a.x - pellet.x, a.y - pellet.y) - Math.hypot(b.x - pellet.x, b.y - pellet.y))[0];
          if (fish) nourish(fish);
        }
        food.length = 0;
        draw();
      }
    }
    function feedAtClick(event) {
      if (event.button !== 0 || document.body.classList.contains('editorial-mode')) return;
      if (event.target.closest('a, button, input, select, textarea, [role="button"], [contenteditable="true"]')) return;
      if (window.getSelection()?.toString()) return;
      const bounds = root.getBoundingClientRect();
      feedFish(event.clientX - bounds.left, event.clientY - bounds.top);
    }
    function nourish(bird) {
      bird.meals++;
      bird.growth = Math.min(1.65, bird.growth + 0.14);
      if (bird.meals >= 4 && birds.length < populationLimit()) {
        bird.meals = 0;
        birds.push({ ...bird, x: (bird.x + 14) % width, y: (bird.y + 14) % height,
          vx: -bird.vy, vy: bird.vx, growth: 0.6, meals: 0, lookTime: 0, nextLook: 5 + Math.random() * 12, phase: Math.random() * Math.PI * 2 });
        births++;
        birds.sort((a, b) => b.depth - a.depth);
        if (feedStatus) feedStatus.textContent = `${births} baby fish born · ${birds.length} in the school`;
      }
    }
    const pointer = { active: false, x: 0, y: 0, radius: 48 };
    function inMouseCircle(point, bodyRadius = 0) {
      return pointer.active && Math.hypot(pointer.x - point.x, pointer.y - point.y) <= pointer.radius + bodyRadius;
    }
    const hero = root.closest('.hero');
    let elapsed = 0;
    function trackPointer(event) {
      if (event.pointerType === 'touch' || event.target?.closest?.('.fish-feeding')) return;
      const bounds = root.getBoundingClientRect();
      pointer.x = event.clientX - bounds.left;
      pointer.y = event.clientY - bounds.top;
      pointer.active = true;
      if (motion.matches) draw();
    }
    function clearPointer() { pointer.active = false; if (motion.matches) draw(); }
    hero?.addEventListener('pointermove', trackPointer, { passive: true });
    hero?.addEventListener('pointerleave', clearPointer);
    hero?.addEventListener('pointercancel', clearPointer);
    function offset(a, b) {
      let x = b.x - a.x, y = b.y - a.y;
      x -= Math.round(x / width) * width;
      y -= Math.round(y / height) * height;
      return { x, y };
    }
    let width = 1;
    let height = 1;
    let frame = 0;
    let lastTime = 0;
    let visible = true;
    let destroyed = false;
    const palette = ['#b5efe5', '#72bdd7', '#556aab'];

    function resize() {
      const oldWidth = width;
      const oldHeight = height;
      width = Math.max(1, root.clientWidth);
      height = Math.max(1, root.clientHeight);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      placePresetDetails();
      for (const swimmer of dragons) {
        swimmer.x *= width / oldWidth;
        swimmer.y *= height / oldHeight;
        swimmer.trail.forEach(point => { point.x *= width / oldWidth; point.y *= height / oldHeight; });
        updateDragon(0, swimmer);
      }
      if (!turtle.ready) { turtle.x = width * 0.78; turtle.y = height * 0.72; turtle.ready = true; }
      else { turtle.x *= width / oldWidth; turtle.y *= height / oldHeight; }
      [...birds, ...whales, ...food].forEach(bird => {
        bird.x *= width / oldWidth;
        bird.y *= height / oldHeight;
      });
      const count = Math.min(150, Math.max(45, Math.round(width * height / 6500)));
      birds.length = Math.min(birds.length, populationLimit());
      while (birds.length < count) {
        const angle = Math.random() * Math.PI * 2;
        const species = birds.length % 23 === 0 ? 'surface' : birds.length % 19 === 0 ? 'angler' : birds.length % 13 === 0 ? 'sword' : 'school';
        const depth = species === 'angler' ? 2 : (species === 'sword' || species === 'surface') ? 0 : birds.length % 3;
        birds.push({
          x: Math.random() * width, y: Math.random() * height,
          vx: Math.cos(angle) * 42, vy: Math.sin(angle) * 42,
          phase: Math.random() * Math.PI * 2, hidden: 0, ax: 0, ay: 0,
          size: species === 'surface' ? 5 : species === 'angler' ? 7 : species === 'sword' ? 5.5 : 2.5 + Math.random() * 2,
          curious: Math.random() < 0.35, nextLook: 2 + Math.random() * 14, lookTime: 0, lookHeading: angle,
          growth: 1, meals: 0, species, depth, color: palette[depth],
        });
      }
      birds.sort((a, b) => b.depth - a.depth);
      const whaleCount = width < 600 ? 1 : 2;
      whales.length = Math.min(whales.length, whaleCount);
      while (whales.length < whaleCount) whales.push({
        x: width * (0.25 + whales.length * 0.5), y: height * 0.35,
        vx: 44, vy: 0, angle: 0, mouth: 0, cooldown: 0,
      });
      draw();
    }

    // Calculate every bird's forces before moving the flock, so iteration order
    // doesn't influence alignment, cohesion, or separation.
    function step(dt) {
      elapsed += dt;
      dragons.forEach(swimmer => updateDragon(dt, swimmer));
      updateTurtle(dt);
      for (const eel of rockEels) {
        const curious = inMouseCircle(eel, 8);
        eel.interest = (eel.interest || 0) + ((curious ? 1 : 0) - (eel.interest || 0)) * Math.min(1, dt * 4);
        const desired = curious ? Math.atan2(pointer.y - eel.y, pointer.x - eel.x) : eel.angle;
        const current = eel.lookAngle ?? eel.angle;
        eel.lookAngle = current + Math.atan2(Math.sin(desired - current), Math.cos(desired - current)) * Math.min(1, dt * 3);
      }
      for (let i = food.length - 1; i >= 0; i--) {
        food[i].life -= dt;
        if (food[i].life <= 0) food.splice(i, 1);
      }
      for (const whale of whales) {
        whale.cooldown = Math.max(0, whale.cooldown - dt);
        let target = null, nearest = Infinity;
        for (const bird of birds) {
          if (bird.hidden > 0) continue;
          const d = offset(whale, bird);
          const distance = Math.hypot(d.x, d.y);
          if (distance < nearest) { target = d; nearest = distance; }
        }
        const guided = inMouseCircle(whale, 24);
        if (guided) target = { x: pointer.x - whale.x, y: pointer.y - whale.y };
        if (target && (guided || whale.cooldown === 0)) {
          const desired = Math.atan2(target.y, target.x);
          const turn = Math.atan2(Math.sin(desired - whale.angle), Math.cos(desired - whale.angle));
          const turnRate = guided ? 2.8 : 0.85;
          whale.angle += Math.max(-turnRate * dt, Math.min(turnRate * dt, turn));
        }
        const speed = guided ? Math.max(8, Math.min(80, Math.hypot(target.x, target.y) * 2)) : whale.cooldown > 0 ? 25 : 52;
        whale.vx = Math.cos(whale.angle) * speed;
        whale.vy = Math.sin(whale.angle) * speed;
        whale.x = (whale.x + whale.vx * dt + width) % width;
        whale.y = (whale.y + whale.vy * dt + height) % height;
        const opening = !guided && nearest < 100 && whale.cooldown === 0 ? 1 : 0;
        whale.mouth += (opening - whale.mouth) * Math.min(1, dt * 8);
        for (const bird of birds) {
          if (guided || bird.hidden > 0 || whale.cooldown > 0 || whale.mouth < 0.4) continue;
          const d = offset(whale, bird);
          const forward = d.x * Math.cos(whale.angle) + d.y * Math.sin(whale.angle);
          const side = -d.x * Math.sin(whale.angle) + d.y * Math.cos(whale.angle);
          if (forward > 12 && forward < 35 && Math.abs(side) < 12) {
            bird.hidden = 2 + Math.random() * 2;
            whale.cooldown = 0.7;
          }
        }
      }
      for (const bird of birds) {
        if (bird.hidden > 0) {
          bird.hidden -= dt;
          if (bird.hidden <= 0) {
            bird.x = Math.random() * width;
            bird.y = Math.random() < 0.5 ? 0 : height;
          }
          continue;
        }
        let count = 0;
        let vx = 0;
        let vy = 0;
        let cx = 0;
        let cy = 0;
        let sx = 0;
        let sy = 0;
        for (const other of birds) {
          if (other === bird || other.hidden > 0 || other.depth !== bird.depth) continue;
          let dx = other.x - bird.x;
          let dy = other.y - bird.y;
          // Neighbors remain neighbors across the wrapped canvas edges.
          dx -= Math.round(dx / width) * width;
          dy -= Math.round(dy / height) * height;
          const distance2 = dx * dx + dy * dy;
          if (distance2 > 90 * 90 || distance2 < 0.001) continue;
          count++;
          vx += other.vx;
          vy += other.vy;
          cx += dx;
          cy += dy;
          if (distance2 < 28 * 28) {
            sx -= dx / distance2;
            sy -= dy / distance2;
          }
        }
        bird.ax = sx * 850;
        bird.ay = sy * 850;
        if (count) {
          bird.ax += (vx / count - bird.vx) * 0.9 + cx / count * 0.45;
          bird.ay += (vy / count - bird.vy) * 0.9 + cy / count * 0.45;
        }
        if (!food.length && !(pointer.active && Math.hypot(pointer.x - bird.x, pointer.y - bird.y) <= pointer.radius)) {
          let nearest = null, distance = Infinity, nearestDragon = dragons[0];
          for (const swimmer of dragons) for (const node of swimmer.nodes) {
            const d = Math.hypot(node.x - bird.x, node.y - bird.y);
            if (d < distance) { distance = d; nearest = node; nearestDragon = swimmer; }
          }
          if (nearest && distance < 155 && distance > 0.1) {
            // Cleaner fish swirl around the body, then dart toward visible parasites.
            const dx = nearest.x - bird.x, dy = nearest.y - bird.y;
            const pull = (distance - 24) * 0.55;
            bird.ax += dx / distance * pull - dy / distance * 20;
            bird.ay += dy / distance * pull + dx / distance * 20;
            const parasite = nearestDragon.parasites.find(item => item.cooldown <= 0 &&
              Math.hypot(nearestDragon.nodes[item.node].x - bird.x, nearestDragon.nodes[item.node].y - bird.y) < 65);
            if (parasite) {
              const spot = nearestDragon.nodes[parasite.node];
              bird.ax += (spot.x - bird.x) * 1.2;
              bird.ay += (spot.y - bird.y) * 1.2;
            }
          }
        }
        if (food.length) {
          let closest = null, distance = Infinity;
          for (const pellet of food) {
            const d = offset(bird, pellet);
            const candidate = Math.hypot(d.x, d.y);
            if (candidate < distance) { distance = candidate; closest = d; }
          }
          if (closest && distance > 0) {
            bird.ax += closest.x / distance * 95;
            bird.ay += closest.y / distance * 95;
          }
        }
        for (const whale of whales) {
          const d = offset(bird, whale);
          const distance = Math.hypot(d.x, d.y) || 1;
          if (distance < 115) {
            const flee = (1 - distance / 115) * 220;
            bird.ax -= d.x / distance * flee;
            bird.ay -= d.y / distance * flee;
          }
        }
        bird.guided = inMouseCircle(bird);
        const threatened = whales.some(whale => Math.hypot(whale.x - bird.x, whale.y - bird.y) < 100);
        if (bird.guided || food.length || threatened) bird.lookTime = 0;
        else if (bird.curious) {
          bird.nextLook -= dt;
          if (bird.nextLook <= 0 && bird.lookTime <= 0) {
            bird.lookTime = 1.5 + Math.random() * 2;
            bird.lookHeading = Math.atan2(bird.vy, bird.vx);
            bird.nextLook = 9 + Math.random() * 15;
          }
          bird.lookTime = Math.max(0, bird.lookTime - dt);
        }
        if (bird.lookTime > 0) {
          bird.ax = -bird.vx * 4;
          bird.ay = -bird.vy * 4;
        }
        if (bird.guided) {
          const dx = pointer.x - bird.x, dy = pointer.y - bird.y;
          const distance = Math.hypot(dx, dy) || 1;
          const speed = Math.min(110, distance * 3.2);
          bird.ax = (dx / distance * speed - bird.vx) * 10 + sx * 90;
          bird.ay = (dy / distance * speed - bird.vy) * 10 + sy * 90;
        }
        const force = Math.hypot(bird.ax, bird.ay);
        const maxForce = bird.guided ? 520 : 65;
        if (force > maxForce) {
          bird.ax *= maxForce / force;
          bird.ay *= maxForce / force;
        }
      }
      for (const bird of birds) {
        if (bird.hidden > 0) continue;
        bird.vx += bird.ax * dt;
        bird.vy += bird.ay * dt;
        const speed = Math.hypot(bird.vx, bird.vy);
        const limited = Math.max(bird.guided || bird.lookTime > 0 ? 0 : 28, Math.min(bird.guided ? 110 : 62, speed));
        if (speed > 0) {
          bird.vx *= limited / speed;
          bird.vy *= limited / speed;
        }
        bird.x = ((bird.x + bird.vx * dt) % width + width) % width;
        bird.y = ((bird.y + bird.vy * dt) % height + height) % height;
      }
    }

    function consumeFood() {
      // Consume after the movement loops; newborns never mutate an active iteration.
      for (let i = food.length - 1; i >= 0; i--) {
        const pellet = food[i];
        const eater = birds.find(bird => {
          if (bird.hidden > 0) return false;
          const d = offset(bird, pellet);
          return Math.hypot(d.x, d.y) < 9 + bird.size * bird.growth;
        });
        if (eater) { food.splice(i, 1); nourish(eater); }
      }
    }

    function drawFishAtDepth(depth) {
      ctx.lineWidth = 1.15;
      ctx.lineCap = 'round';
      for (const bird of birds) {
        if (bird.hidden > 0 || bird.depth !== depth) continue;
        ctx.save();
        ctx.translate(bird.x, bird.y);
        ctx.rotate(bird.lookTime > 0 ? bird.lookHeading + Math.sin(elapsed * 1.7 + bird.phase) * 0.4 : Math.atan2(bird.vy, bird.vx));
        if (bird.species === 'surface') {
          // Thin spreading chevrons trail behind the surface swimmers.
          ctx.save();
          ctx.strokeStyle = '#c4f5eb';
          ctx.lineWidth = 0.8;
          for (let ripple = 0; ripple < 3; ripple++) {
            const travel = (elapsed * 0.7 + ripple / 3 + bird.phase) % 1;
            const back = 10 + travel * 32;
            const spread = 4 + travel * 14;
            ctx.globalAlpha = (1 - travel) * 0.22;
            ctx.beginPath();
            ctx.moveTo(-back - 9, -spread);
            ctx.quadraticCurveTo(-back + 7, 0, -back - 9, spread);
            ctx.stroke();
          }
          ctx.restore();
        }
        ctx.fillStyle = bird.color;
        ctx.globalAlpha = [0.85, 0.52, 0.3][bird.depth];
        const depthScale = [1, 0.8, 0.62][bird.depth];
        ctx.scale(depthScale * bird.growth, depthScale * bird.growth);
        const length = bird.size * (bird.species === 'sword' ? 4.2 : bird.species === 'angler' ? 2.4 : 3);
        // The head stays still; the traveling wave grows toward the tail.
        const wave = t => Math.sin(elapsed * 9 - t * 5 + bird.phase) * t * t * bird.size * 0.7;
        // Paired pectoral fins read as a fish viewed from above.
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(length * 0.16, side * bird.size * 0.35);
          ctx.quadraticCurveTo(-length * 0.12, side * bird.size * 1.15,
            -length * 0.26, side * bird.size * 0.9);
          ctx.lineTo(-length * 0.12, side * bird.size * 0.3);
          ctx.closePath();
          ctx.fill();
        }
        ctx.beginPath();
        ctx.moveTo(length * 0.4, 0);
        for (let side = -1; side <= 1; side += 2) {
          for (let i = 0; i <= 10; i++) {
            const t = side === -1 ? i / 10 : 1 - i / 10;
            const thickness = Math.sqrt(Math.max(0, Math.sin(Math.PI * t))) * (1 - t * 0.72) * bird.size * (bird.species === 'angler' ? 1.45 : bird.species === 'sword' ? 0.65 : 0.9);
            ctx.lineTo(length * (0.4 - t), wave(t) + side * thickness);
          }
        }
        ctx.closePath();
        ctx.fill();
        const tail = wave(1);
        ctx.beginPath();
        ctx.moveTo(-length * 0.55, tail);
        ctx.lineTo(-length * 0.95, tail - bird.size * 0.65);
        ctx.lineTo(-length * 0.79, tail);
        ctx.lineTo(-length * 0.95, tail + bird.size * 0.65);
        ctx.closePath();
        ctx.fill();
        if (bird.species === 'sword') {
          // Long, narrow bill, aligned with the steady head.
          ctx.beginPath();
          ctx.moveTo(length * 0.31, -bird.size * 0.13);
          ctx.lineTo(length * 1.1, 0);
          ctx.lineTo(length * 0.31, bird.size * 0.13);
          ctx.closePath();
          ctx.fill();
        }
        if (bird.species === 'angler') {
          const lureY = Math.sin(elapsed * 2 + bird.phase) * 2;
          ctx.strokeStyle = '#8399c3';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(length * 0.1, 0);
          ctx.quadraticCurveTo(length * 0.65, -bird.size, length * 0.9, lureY);
          ctx.stroke();
          ctx.save();
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = '#b9ffe2';
          ctx.shadowColor = '#7fffd4';
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(length * 0.9, lureY, 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        // Two eyes along the sides of the stable, rounded head.
        ctx.fillStyle = '#142638';
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(length * 0.21, side * bird.size * 0.38, bird.size * 0.14, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    function draw() {
      ctx.clearRect(0, 0, width, height);
      if (seabed) ctx.drawImage(seabed, 0, 0, width, height);
      // Interleave swimmers with the terraces so shallower reefs obscure deep fish.
      for (let depth = 2; depth >= 0; depth--) {
        if (reefLayers[depth]) ctx.drawImage(reefLayers[depth], 0, 0, width, height);
        if (depth === 0 && caustics) {
          ctx.save();
          ctx.globalAlpha = 0.25 + Math.sin(elapsed * 0.65) * 0.055;
          ctx.drawImage(caustics, 0, 0, width, height);
          ctx.restore();
        }
        drawRockEels(depth);
        drawSeaweed(depth);
        drawAnemones(depth);
        if (depth === 0) { dragons.forEach(drawDragon); drawTurtle(); }
        drawFishAtDepth(depth);
      }
      for (const whale of whales) {
        ctx.save();
        ctx.translate(whale.x, whale.y);
        ctx.rotate(whale.angle);
        const tail = Math.sin(elapsed * 3.5) * 5;
        ctx.globalAlpha = 0.8;
        ctx.fillStyle = '#7193b5';
        ctx.beginPath();
        ctx.moveTo(29, -3);
        ctx.bezierCurveTo(29, -24, -13, -25, -37, tail);
        ctx.bezierCurveTo(-9, 20, 24, 20, 29, 5);
        ctx.closePath();
        ctx.fill();
        // Wide flukes and paired pectoral fins keep the whales top-down too.
        ctx.beginPath();
        ctx.moveTo(-33, tail);
        ctx.quadraticCurveTo(-48, tail - 18, -55, tail - 11);
        ctx.lineTo(-45, tail);
        ctx.lineTo(-55, tail + 11);
        ctx.quadraticCurveTo(-46, tail + 18, -33, tail);
        ctx.fill();
        ctx.fillStyle = '#506c91';
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(-2, side * 8);
          ctx.quadraticCurveTo(-17, side * 31, -20, side * 20);
          ctx.lineTo(-13, side * 5);
          ctx.fill();
        }
        // The dark mouth opens toward the prey, then closes after a bite.
        ctx.fillStyle = '#101c30';
        ctx.beginPath();
        ctx.moveTo(26, -5);
        ctx.quadraticCurveTo(29, 0, 26, 5);
        ctx.quadraticCurveTo(26 - whale.mouth * 7, 0, 26, -5);
        ctx.fill();
        ctx.fillStyle = '#e2efff';
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(15, side * 10, 1.7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      ctx.save();
      ctx.fillStyle = '#f3d69a';
      for (const pellet of food) {
        ctx.globalAlpha = Math.min(0.9, pellet.life / 2);
        ctx.beginPath();
        ctx.arc(pellet.x, pellet.y, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      drawPointer();
    }

    function drawPointer() {
      if (!pointer.active) return;
      ctx.save();
      ctx.fillStyle = 'rgba(151, 225, 238, 0.045)';
      ctx.strokeStyle = 'rgba(178, 236, 243, 0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(pointer.x, pointer.y, pointer.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(211, 250, 255, 0.8)';
      ctx.beginPath();
      ctx.arc(pointer.x, pointer.y, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    function animate(time) {
      const dt = lastTime ? Math.min((time - lastTime) / 1000, 0.04) : 0;
      lastTime = time;
      step(dt);
      consumeFood();
      dragons.forEach(cleanDragon);
      draw();
      frame = requestAnimationFrame(animate);
    }

    function syncAnimation() {
      cancelAnimationFrame(frame);
      lastTime = 0;
      if (!destroyed && visible && !document.hidden && !motion.matches) {
        frame = requestAnimationFrame(animate);
      }
    }

    const resizeObserver = new ResizeObserver(resize);
    const intersectionObserver = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      syncAnimation();
    });
    resize();
    loadPreset().catch(() => {
      // Keep the interactive animals usable if a static asset cannot be fetched.
    });
    hero?.addEventListener('click', feedAtClick);
    resizeObserver.observe(root);
    intersectionObserver.observe(root);
    document.addEventListener('visibilitychange', syncAnimation);
    motion.addEventListener('change', syncAnimation);
    syncAnimation();

    window.boidsAPI = {
      getCount: () => birds.length,
      destroy() {
        destroyed = true;
        cancelAnimationFrame(frame);
        resizeObserver.disconnect();
        intersectionObserver.disconnect();
        document.removeEventListener('visibilitychange', syncAnimation);
        motion.removeEventListener('change', syncAnimation);
        hero?.removeEventListener('pointermove', trackPointer);
        hero?.removeEventListener('pointerleave', clearPointer);
        hero?.removeEventListener('pointercancel', clearPointer);
        hero?.removeEventListener('click', feedAtClick);
        canvas.remove();
      },
    };
  }
}
