class WeatherCanvas {
  constructor(canvasId, options = {}) {
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) return;
    
    this.isResponsive = options.responsive || false;
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    
    this.updateDimensions();

    this.currentCondition = '';
    this.particles = [];
    this.maxParticles = this.isResponsive ? 140 : 110;
    this.clouds = [];
    this.stars = [];
    this.fogBands = [];
    
    this.cachedSkyGradient = null;
    this.cachedSunGlow = null;
    this.cachedMoonGlow = null;
    this.cachedCloudPrefix = 'rgba(255, 255, 255, ';
    this.sunCoords = { x: 710, y: 60, r: 220 };
    this.moonCoords = { x: 690, y: 70, r: 190 };

    this.lightningTimer = 0;
    this.lightningAlpha = 0;
    this.lightningNextTrigger = 120 + Math.floor(Math.random() * 180);
    this.animId = null;

    this.initPools();
    this.setCondition('clear-day');

    if (this.isResponsive) {
      let resizeTimer = null;
      window.addEventListener('resize', () => {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          this.updateDimensions();
          this.buildGradientsCache();
          this.initPools();
          this.resetParticlesForCondition();
        }, 150);
      });
    }

    this.start();
  }

  updateDimensions() {
    if (this.isResponsive) {
      this.width = window.innerWidth || document.documentElement.clientWidth || 800;
      this.height = window.innerHeight || document.documentElement.clientHeight || 480;
    } else {
      this.width = 800;
      this.height = 480;
    }
    this.canvas.width = this.width;
    this.canvas.height = this.height;
  }

  initPools() {
    // 1. Partículas
    this.particles = new Array(this.maxParticles);
    for (let i = 0; i < this.maxParticles; i++) {
      this.particles[i] = {
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        vx: 0,
        vy: 0,
        size: 1,
        alpha: 1,
        length: 10,
        phase: Math.random() * 6.28,
        active: false
      };
    }

    // 2. Estrellas
    const starCount = this.isResponsive ? 55 : 45;
    this.stars = new Array(starCount);
    for (let i = 0; i < starCount; i++) {
      this.stars[i] = {
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        size: Math.random() * 1.4 + 0.6,
        baseAlpha: Math.random() * 0.5 + 0.35,
        twinkleSpeed: Math.random() * 0.03 + 0.015,
        phase: Math.random() * 6.28
      };
    }

    // 3. Nubes
    const rBase = Math.min(this.width, this.height);
    this.clouds = [
      { x: -50, y: this.height * 0.08, speed: 0.18, radius: rBase * 0.35, alpha: 0.22 },
      { x: this.width * 0.28, y: this.height * 0.12, speed: 0.25, radius: rBase * 0.42, alpha: 0.25 },
      { x: this.width * 0.65, y: this.height * 0.07, speed: 0.16, radius: rBase * 0.38, alpha: 0.20 },
      { x: this.width * 0.95, y: this.height * 0.14, speed: 0.28, radius: rBase * 0.45, alpha: 0.26 }
    ];

    // 4. Niebla
    this.fogBands = [
      { y: this.height * 0.20, speed: 0.12, height: this.height * 0.35, alpha: 0.20, phase: 0 },
      { y: this.height * 0.50, speed: 0.16, height: this.height * 0.40, alpha: 0.22, phase: 1.5 }
    ];
  }

  setCondition(condition) {
    if (this.currentCondition === condition) return;
    this.currentCondition = condition;
    this.buildGradientsCache();
    this.resetParticlesForCondition();
  }

  buildGradientsCache() {
    const ctx = this.ctx;
    const c = this.currentCondition;
    const isDay = this.isDaytime(c);

    // 1. Gradiente del cielo
    const sky = ctx.createLinearGradient(0, 0, 0, this.height);
    if (c.includes('clear')) {
      if (isDay) {
        sky.addColorStop(0, '#0284c7');
        sky.addColorStop(0.5, '#0ea5e9');
        sky.addColorStop(1, '#38bdf8');
      } else {
        sky.addColorStop(0, '#020617');
        sky.addColorStop(0.5, '#080f26');
        sky.addColorStop(1, '#0f172a');
      }
    } else if (c.includes('partly-cloudy')) {
      if (isDay) {
        sky.addColorStop(0, '#0284c7');
        sky.addColorStop(0.55, '#38bdf8');
        sky.addColorStop(1, '#bae6fd');
      } else {
        sky.addColorStop(0, '#030712');
        sky.addColorStop(0.55, '#090f20');
        sky.addColorStop(1, '#111827');
      }
    } else if (c.includes('cloudy')) {
      if (isDay) {
        sky.addColorStop(0, '#526071');
        sky.addColorStop(0.5, '#758498');
        sky.addColorStop(1, '#b0c0d4');
      } else {
        sky.addColorStop(0, '#06080e');
        sky.addColorStop(0.55, '#0c101a');
        sky.addColorStop(1, '#131824');
      }
    } else if (c.includes('thunderstorm')) {
      if (isDay) {
        sky.addColorStop(0, '#1e1b4b');
        sky.addColorStop(0.6, '#312e81');
        sky.addColorStop(1, '#4338ca');
      } else {
        sky.addColorStop(0, '#020208');
        sky.addColorStop(0.55, '#060714');
        sky.addColorStop(1, '#0c0d20');
      }
    } else if (c.includes('rain')) {
      if (isDay) {
        sky.addColorStop(0, '#1e3a5f');
        sky.addColorStop(0.5, '#33537a');
        sky.addColorStop(1, '#4d729f');
      } else {
        sky.addColorStop(0, '#03050c');
        sky.addColorStop(0.55, '#070c18');
        sky.addColorStop(1, '#0d1424');
      }
    } else if (c.includes('snow')) {
      if (isDay) {
        sky.addColorStop(0, '#475569');
        sky.addColorStop(0.5, '#64748b');
        sky.addColorStop(1, '#cbd5e1');
      } else {
        sky.addColorStop(0, '#050811');
        sky.addColorStop(0.55, '#0a1120');
        sky.addColorStop(1, '#121c2e');
      }
    } else if (c.includes('fog')) {
      if (isDay) {
        sky.addColorStop(0, '#64748b');
        sky.addColorStop(0.5, '#94a3b8');
        sky.addColorStop(1, '#cbd5e1');
      } else {
        sky.addColorStop(0, '#060910');
        sky.addColorStop(0.55, '#0d131e');
        sky.addColorStop(1, '#141c28');
      }
    } else {
      sky.addColorStop(0, isDay ? '#0284c7' : '#020617');
      sky.addColorStop(1, isDay ? '#38bdf8' : '#0f172a');
    }
    this.cachedSkyGradient = sky;

    // 2. Sol / Luna
    const sunX = Math.round(this.width * 0.85);
    const sunY = Math.round(this.height * 0.12);
    const sunRadius = Math.round(Math.min(this.width, this.height) * 0.45);
    const sunGrad = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, sunRadius);
    sunGrad.addColorStop(0, 'rgba(254, 240, 138, 0.40)');
    sunGrad.addColorStop(0.4, 'rgba(251, 191, 36, 0.16)');
    sunGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
    this.cachedSunGlow = sunGrad;
    this.sunCoords = { x: sunX, y: sunY, r: sunRadius };

    const moonX = Math.round(this.width * 0.85);
    const moonY = Math.round(this.height * 0.14);
    const moonRadius = Math.round(Math.min(this.width, this.height) * 0.40);
    const moonGrad = ctx.createRadialGradient(moonX, moonY, 8, moonX, moonY, moonRadius);
    moonGrad.addColorStop(0, 'rgba(226, 232, 240, 0.20)');
    moonGrad.addColorStop(0.35, 'rgba(148, 163, 184, 0.07)');
    moonGrad.addColorStop(1, 'rgba(148, 163, 184, 0)');
    this.cachedMoonGlow = moonGrad;
    this.moonCoords = { x: moonX, y: moonY, r: moonRadius };

    // 3. Color base de nubes
    if (c.includes('fog')) {
      this.cachedCloudPrefix = isDay ? 'rgba(241, 245, 249, ' : 'rgba(22, 30, 44, ';
    } else if (c.includes('partly-cloudy')) {
      this.cachedCloudPrefix = isDay ? 'rgba(255, 255, 255, ' : 'rgba(15, 23, 42, ';
    } else if (c.includes('thunderstorm')) {
      this.cachedCloudPrefix = isDay ? 'rgba(30, 27, 75, ' : 'rgba(10, 11, 24, ';
    } else if (c.includes('rain')) {
      this.cachedCloudPrefix = isDay ? 'rgba(71, 85, 105, ' : 'rgba(8, 12, 22, ';
    } else if (c.includes('snow')) {
      this.cachedCloudPrefix = isDay ? 'rgba(203, 213, 225, ' : 'rgba(14, 20, 32, ';
    } else if (isDay) {
      this.cachedCloudPrefix = 'rgba(226, 232, 240, ';
    } else {
      this.cachedCloudPrefix = 'rgba(11, 15, 25, ';
    }
  }

  resetParticlesForCondition() {
    const c = this.currentCondition;

    if (c.includes('rain') || c.includes('thunderstorm')) {
      const isHeavy = c.includes('heavy') || c.includes('thunderstorm');
      const count = isHeavy ? 100 : 60;
      for (let i = 0; i < this.maxParticles; i++) {
        const p = this.particles[i];
        p.active = i < count;
        p.x = Math.random() * (this.width + 100) - 50;
        p.y = Math.random() * this.height;
        p.vx = -1.5 - Math.random() * 1.5;
        p.vy = isHeavy ? 14 + Math.random() * 6 : 9 + Math.random() * 5;
        p.length = isHeavy ? 16 + Math.random() * 10 : 9 + Math.random() * 8;
        p.size = 1.2;
        p.alpha = 0.45 + Math.random() * 0.4;
      }
    } else if (c.includes('snow')) {
      const count = 70;
      for (let i = 0; i < this.maxParticles; i++) {
        const p = this.particles[i];
        p.active = i < count;
        p.x = Math.random() * this.width;
        p.y = Math.random() * this.height;
        p.vx = (Math.random() - 0.5) * 0.35;
        p.vy = 0.8 + Math.random() * 1.1;
        p.size = 1.6 + Math.random() * 2.2;
        p.phase = Math.random() * 6.28;
        p.alpha = 0.45 + Math.random() * 0.45;
      }
    } else if (c.includes('clear-day')) {
      const count = 25;
      for (let i = 0; i < this.maxParticles; i++) {
        const p = this.particles[i];
        p.active = i < count;
        p.x = Math.random() * this.width;
        p.y = Math.random() * this.height;
        p.vx = (Math.random() - 0.5) * 0.2;
        p.vy = -0.15 - Math.random() * 0.2;
        p.size = 2 + Math.random() * 2.5;
        p.alpha = 0.15 + Math.random() * 0.25;
      }
    } else {
      for (let i = 0; i < this.maxParticles; i++) {
        this.particles[i].active = false;
      }
    }
  }

  isDaytime(c) {
    return !c.includes('night');
  }

  shouldShowStars(c) {
    if (this.isDaytime(c)) return false;
    if (c.includes('rain') || c.includes('thunderstorm') || c.includes('snow') || c.includes('fog') || c.includes('cloudy-night')) {
      return false;
    }
    return c.includes('clear') || c.includes('partly-cloudy');
  }

  update() {
    const c = this.currentCondition;

    // 1. Nubes
    for (let i = 0; i < this.clouds.length; i++) {
      const cloud = this.clouds[i];
      cloud.x += cloud.speed;
      if (cloud.x - cloud.radius > this.width) {
        cloud.x = -cloud.radius;
      }
    }

    // 2. Niebla
    if (c.includes('fog')) {
      for (let i = 0; i < this.fogBands.length; i++) {
        this.fogBands[i].phase += 0.015;
      }
    }

    // 3. Relámpago
    if (c.includes('thunderstorm')) {
      if (this.lightningAlpha > 0) {
        this.lightningAlpha -= 0.05;
        if (this.lightningAlpha < 0) this.lightningAlpha = 0;
      }
      this.lightningTimer++;
      if (this.lightningTimer >= this.lightningNextTrigger) {
        this.lightningAlpha = 0.85;
        this.lightningTimer = 0;
        this.lightningNextTrigger = 110 + Math.floor(Math.random() * 200);
      }
    } else {
      this.lightningAlpha = 0;
    }

    // 4. Partículas
    if (c.includes('rain') || c.includes('thunderstorm')) {
      for (let i = 0; i < this.maxParticles; i++) {
        const p = this.particles[i];
        if (!p.active) continue;
        p.x += p.vx;
        p.y += p.vy;
        if (p.y > this.height) {
          p.y = -p.length;
          p.x = Math.random() * (this.width + 100) - 50;
        }
      }
    } else if (c.includes('snow')) {
      for (let i = 0; i < this.maxParticles; i++) {
        const p = this.particles[i];
        if (!p.active) continue;
        p.phase += 0.025;
        p.x += Math.sin(p.phase) * 0.55;
        p.y += p.vy;
        if (p.y > this.height) {
          p.y = -5;
          p.x = Math.random() * this.width;
        }
      }
    } else if (c.includes('clear-day')) {
      for (let i = 0; i < this.maxParticles; i++) {
        const p = this.particles[i];
        if (!p.active) continue;
        p.x += p.vx;
        p.y += p.vy;
        if (p.y < 0) p.y = this.height + 5;
        if (p.x < 0) p.x = this.width;
        if (p.x > this.width) p.x = 0;
      }
    }
  }

  draw() {
    const ctx = this.ctx;
    const c = this.currentCondition;
    const isDay = this.isDaytime(c);

    // 1. Fondo
    ctx.fillStyle = this.cachedSkyGradient;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Estrellas
    if (this.shouldShowStars(c)) {
      this.drawStars();
    }

    // 3. Sol / Luna
    if (isDay && (c.includes('clear') || c.includes('partly-cloudy'))) {
      ctx.fillStyle = this.cachedSunGlow;
      ctx.beginPath();
      ctx.arc(this.sunCoords.x, this.sunCoords.y, this.sunCoords.r, 0, 6.28);
      ctx.fill();
    } else if (!isDay && c.includes('clear')) {
      ctx.fillStyle = this.cachedMoonGlow;
      ctx.beginPath();
      ctx.arc(this.moonCoords.x, this.moonCoords.y, this.moonCoords.r, 0, 6.28);
      ctx.fill();
    }

    // 4. Nubes / Niebla
    if (c.includes('cloud') || c.includes('fog') || c.includes('rain') || c.includes('snow') || c.includes('thunderstorm')) {
      this.drawClouds();
    }

    // 5. Partículas
    this.drawParticles(c);

    // 6. Relámpago
    if (this.lightningAlpha > 0) {
      ctx.fillStyle = `rgba(230, 240, 255, ${this.lightningAlpha * 0.9})`;
      ctx.fillRect(0, 0, this.width, this.height);
    }
  }

  drawStars() {
    const ctx = this.ctx;
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      s.phase += s.twinkleSpeed;
      const alpha = s.baseAlpha + Math.sin(s.phase) * 0.25;
      ctx.globalAlpha = alpha > 0.1 ? (alpha < 0.95 ? alpha : 0.95) : 0.1;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size, 0, 6.28);
      ctx.fill();
    }
    ctx.globalAlpha = 1.0;
  }

  drawClouds() {
    const ctx = this.ctx;
    const prefix = this.cachedCloudPrefix;

    for (let i = 0; i < this.clouds.length; i++) {
      const cloud = this.clouds[i];
      const grad = ctx.createRadialGradient(
        cloud.x, cloud.y, 10,
        cloud.x, cloud.y, cloud.radius
      );
      grad.addColorStop(0, `${prefix}${cloud.alpha * 1.4})`);
      grad.addColorStop(0.7, `${prefix}${cloud.alpha * 0.7})`);
      grad.addColorStop(1, `${prefix}0)`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cloud.x, cloud.y, cloud.radius, 0, 6.28);
      ctx.fill();
    }
  }

  drawParticles(c) {
    const ctx = this.ctx;

    if (c.includes('rain') || c.includes('thunderstorm')) {
      ctx.strokeStyle = this.isDaytime(c) ? 'rgba(186, 230, 253, 0.75)' : 'rgba(147, 197, 253, 0.55)';
      ctx.lineWidth = c.includes('heavy') || c.includes('thunderstorm') ? 1.4 : 1.1;
      ctx.beginPath();
      for (let i = 0; i < this.maxParticles; i++) {
        const p = this.particles[i];
        if (!p.active) continue;
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + p.vx * 1.5, p.y + p.length);
      }
      ctx.stroke();
    } else if (c.includes('snow')) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      for (let i = 0; i < this.maxParticles; i++) {
        const p = this.particles[i];
        if (!p.active) continue;
        ctx.moveTo(p.x + p.size, p.y);
        ctx.arc(p.x, p.y, p.size, 0, 6.28);
      }
      ctx.fill();
    } else if (c.includes('clear-day')) {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.35)';
      ctx.beginPath();
      for (let i = 0; i < this.maxParticles; i++) {
        const p = this.particles[i];
        if (!p.active) continue;
        ctx.moveTo(p.x + p.size, p.y);
        ctx.arc(p.x, p.y, p.size, 0, 6.28);
      }
      ctx.fill();
    }
  }

  start() {
    const loop = () => {
      this.update();
      this.draw();
      this.animId = requestAnimationFrame(loop);
    };
    this.animId = requestAnimationFrame(loop);
  }

  stop() {
    if (this.animId) {
      cancelAnimationFrame(this.animId);
      this.animId = null;
    }
  }
}

window.WeatherCanvas = WeatherCanvas;
