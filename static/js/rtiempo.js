(function () {
  'use strict';

  const ICONS_BASE = '/static/img/weather_icons/';
  const FROG_BASE = '/static/img/frog/';
  const AUTO_REFRESH_MS = 15 * 60 * 1000;

  const THEME_COLORS = {
    'clear-day': '#0284c7',
    'clear-night': '#020617',
    'partly-cloudy-day': '#0284c7',
    'partly-cloudy-night': '#030712',
    'cloudy-day': '#526071',
    'cloudy-night': '#06080e',
    'rain-day': '#1e3a5f',
    'rain-night': '#03050c',
    'heavy-rain-day': '#1e3a5f',
    'heavy-rain-night': '#03050c',
    'thunderstorm-day': '#1e1b4b',
    'thunderstorm-night': '#020208',
    'snow-day': '#475569',
    'snow-night': '#050811',
    'fog-day': '#64748b',
    'fog-night': '#060910'
  };

  let weatherCanvas = null;
  let toastTimer = null;
  let isFetching = false;
  let lastFetchTs = Date.now();
  let currentAdviceList = [];
  let currentAdviceIndex = 0;

  const elStatusDot = document.getElementById('status-dot');
  const elUpdatedTime = document.getElementById('updated-time');
  const elBtnRefresh = document.getElementById('btn-refresh');
  const elMetaTheme = document.getElementById('meta-theme-color');
  const elToast = document.getElementById('toast-msg');

  const elHeroCity = document.getElementById('hero-city');
  const elHeroIcon = document.getElementById('hero-icon');
  const elHeroTemp = document.getElementById('hero-temp-val');
  const elHeroDesc = document.getElementById('hero-desc');
  const elHeroMax = document.getElementById('hero-max');
  const elHeroMin = document.getElementById('hero-min');
  const elHeroAdviceBtn = document.getElementById('hero-advice');
  const elHeroAdvice = document.getElementById('hero-advice-text');
  const elFrogMascot = document.getElementById('frog-mascot');

  const elHourlyStrip = document.getElementById('hourly-strip');
  const elDailyList = document.getElementById('daily-list');
  const elForecastCount = document.getElementById('forecast-days-count');

  const elDetailApparent = document.getElementById('detail-apparent');
  const elDetailPop = document.getElementById('detail-pop');
  const elDetailHumidity = document.getElementById('detail-humidity');
  const elDetailWind = document.getElementById('detail-wind');
  const elDetailSunrise = document.getElementById('detail-sunrise');
  const elDetailSunset = document.getElementById('detail-sunset');

  function roundTemp(val) {
    return Number.isFinite(Number(val)) ? Math.round(Number(val)) : '--';
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(message) {
    if (!elToast) return;
    elToast.textContent = message;
    elToast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elToast.classList.remove('show'), 2400);
  }

  function applyTheme(condition, isDay) {
    const cond = condition || 'clear-day';
    const dayFlag = typeof isDay === 'boolean' ? isDay : !cond.includes('night');

    document.body.className = `${dayFlag ? 'is-day' : 'is-night'} theme-${cond}`;

    if (weatherCanvas) {
      weatherCanvas.setCondition(cond);
    }

    if (elMetaTheme) {
      elMetaTheme.setAttribute('content', THEME_COLORS[cond] || (dayFlag ? '#0284c7' : '#020617'));
    }
  }

  function renderHourly(hourly) {
    if (!elHourlyStrip) return;
    if (!Array.isArray(hourly) || hourly.length === 0) {
      elHourlyStrip.innerHTML = '<div class="empty-state-msg">No hay previsión horaria disponible.</div>';
      return;
    }

    elHourlyStrip.innerHTML = hourly
      .map((item, idx) => {
        const popHtml = item.pop >= 15
          ? `<div class="hourly-pop">${item.pop}%</div>`
          : '<div class="hourly-pop"></div>';

        return `
          <div class="hourly-item ${idx === 0 ? 'is-now' : ''}">
            <div class="hourly-time">${escapeHtml(item.time)}</div>
            <img
              src="${ICONS_BASE}${encodeURIComponent(item.icon || 'not_available.svg')}"
              alt="${escapeHtml(item.description || '')}"
              class="hourly-icon"
              loading="lazy"
            >
            ${popHtml}
            <div class="hourly-temp">${roundTemp(item.temp)}°</div>
          </div>
        `;
      })
      .join('');
  }

  function renderDaily(daily, weekMin, weekMax) {
    if (!elDailyList) return;
    if (!Array.isArray(daily) || daily.length === 0) {
      elDailyList.innerHTML = '<div class="empty-state-msg">No hay previsión semanal disponible.</div>';
      if (elForecastCount) elForecastCount.textContent = '0 días';
      return;
    }

    if (elForecastCount) {
      elForecastCount.textContent = `${daily.length} días`;
    }

    const minGlobal = Number.isFinite(Number(weekMin)) ? Number(weekMin) : Math.min(...daily.map((d) => d.temp_min));
    const maxGlobal = Number.isFinite(Number(weekMax)) ? Number(weekMax) : Math.max(...daily.map((d) => d.temp_max));
    const span = Math.max(maxGlobal - minGlobal, 1);

    elDailyList.innerHTML = daily
      .map((day, idx) => {
        const leftPct = Math.max(0, Math.min(100, ((day.temp_min - minGlobal) / span) * 100));
        const widthPct = Math.max(8, Math.min(100 - leftPct, ((day.temp_max - day.temp_min) / span) * 100));
        const popHtml = day.pop >= 15 ? `<span class="daily-pop">${day.pop}%</span>` : '';

        return `
          <div class="daily-row-wrap ${idx === 0 ? 'expanded' : ''}">
            <button type="button" class="daily-row" aria-expanded="${idx === 0 ? 'true' : 'false'}">
              <div class="daily-day-col">
                <span class="daily-day-name">${escapeHtml(day.day_label)}</span>
                <span class="daily-day-date">${escapeHtml(day.short_date)}</span>
              </div>

              <div class="daily-icon-col">
                <img
                  src="${ICONS_BASE}${encodeURIComponent(day.icon || 'not_available.svg')}"
                  alt="${escapeHtml(day.description || '')}"
                  class="daily-icon"
                  loading="lazy"
                >
                ${popHtml}
              </div>

              <span class="daily-temp-min">${roundTemp(day.temp_min)}°</span>

              <div class="temp-bar-track" aria-hidden="true">
                <div class="temp-bar-fill" style="left: ${leftPct.toFixed(1)}%; width: ${widthPct.toFixed(1)}%;"></div>
              </div>

              <span class="daily-temp-max">${roundTemp(day.temp_max)}°</span>
            </button>

            <div class="daily-extra">
              <div class="daily-extra-desc">${escapeHtml(day.day_full)} · ${escapeHtml(day.description)}</div>
              <div class="daily-extra-grid">
                <div class="daily-extra-item">
                  <i class="fa-solid fa-umbrella"></i>
                  <span>Lluvia: <strong>${day.pop}%</strong> (${Number(day.precipitation_sum || 0).toFixed(1)} mm)</span>
                </div>
                <div class="daily-extra-item">
                  <i class="fa-solid fa-wind"></i>
                  <span>Viento: <strong>${roundTemp(day.wind_speed_max)} km/h</strong></span>
                </div>
                <div class="daily-extra-item">
                  <i class="fa-solid fa-sun"></i>
                  <span>Amanecer: <strong>${escapeHtml(day.sunrise)}</strong></span>
                </div>
                <div class="daily-extra-item">
                  <i class="fa-solid fa-moon"></i>
                  <span>Atardecer: <strong>${escapeHtml(day.sunset)}</strong></span>
                </div>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    // Permitir desplegar cualquier día al tocarlo
    elDailyList.querySelectorAll('.daily-row').forEach((btn) => {
      btn.addEventListener('click', () => {
        const wrap = btn.closest('.daily-row-wrap');
        if (!wrap) return;
        const willExpand = !wrap.classList.contains('expanded');
        wrap.classList.toggle('expanded', willExpand);
        btn.setAttribute('aria-expanded', willExpand ? 'true' : 'false');
      });
    });
  }

  function renderWeather(data) {
    if (!data) return;

    applyTheme(data.condition, data.is_day);

    if (elStatusDot) {
      elStatusDot.classList.toggle('connected', !data.offline);
    }
    if (elUpdatedTime) {
      elUpdatedTime.textContent = data.updated_at || '--:--';
    }

    if (elHeroCity) elHeroCity.textContent = data.city_name || 'Vitoria-Gasteiz · Ariznavarra';
    if (elHeroIcon) {
      elHeroIcon.src = `${ICONS_BASE}${encodeURIComponent(data.icon || 'not_available.svg')}`;
      elHeroIcon.alt = data.description || 'Estado del tiempo';
    }
    if (elHeroTemp) elHeroTemp.textContent = roundTemp(data.temp);
    if (elHeroDesc) elHeroDesc.textContent = data.description || '';
    if (elHeroMax) elHeroMax.textContent = `${roundTemp(data.temp_max)}°`;
    if (elHeroMin) elHeroMin.textContent = `${roundTemp(data.temp_min)}°`;

    // Actualizar ranita según el estado meteorológico (sin interacción)
    if (elFrogMascot && data.mascot_image) {
      elFrogMascot.src = `${FROG_BASE}${encodeURIComponent(data.mascot_image)}`;
      elFrogMascot.dataset.state = data.mascot_state || 'nublado';
    }

    // Actualizar frase y lista de bromas/consejos de esta categoría
    if (Array.isArray(data.advice_list) && data.advice_list.length > 0) {
      currentAdviceList = data.advice_list;
      const foundIdx = currentAdviceList.indexOf(data.advice);
      currentAdviceIndex = foundIdx >= 0 ? foundIdx : 0;
    } else if (data.advice) {
      currentAdviceList = [data.advice];
      currentAdviceIndex = 0;
    }
    if (elHeroAdvice) elHeroAdvice.textContent = data.advice || '';

    if (elDetailApparent) elDetailApparent.textContent = `${roundTemp(data.apparent_temp)}°C`;
    if (elDetailPop) elDetailPop.textContent = `${data.precipitation_prob ?? 0}%`;
    if (elDetailHumidity) elDetailHumidity.textContent = `${data.humidity ?? 0}%`;
    if (elDetailWind) {
      elDetailWind.innerHTML = `${roundTemp(data.wind_speed)} <small>km/h ${escapeHtml(data.wind_direction || '')}</small>`;
    }
    if (elDetailSunrise) elDetailSunrise.textContent = data.sunrise || '—';
    if (elDetailSunset) elDetailSunset.textContent = data.sunset || '—';

    renderHourly(data.hourly);
    renderDaily(data.daily, data.week_min, data.week_max);
  }

  async function fetchWeather(forceRefresh = false) {
    if (isFetching) return;
    isFetching = true;

    if (elBtnRefresh) elBtnRefresh.classList.add('is-loading');

    try {
      const endpoint = forceRefresh ? '/api/weather/refresh' : '/api/weather';
      const options = forceRefresh ? { method: 'POST' } : { method: 'GET' };
      const res = await fetch(endpoint, options);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      renderWeather(data);
      lastFetchTs = Date.now();

      if (forceRefresh) {
        showToast(data.offline ? 'Sin conexión con Open-Meteo' : 'Tiempo actualizado');
      }
    } catch (err) {
      console.warn('Error obteniendo el tiempo:', err);
      if (elStatusDot) elStatusDot.classList.remove('connected');
      if (forceRefresh) {
        showToast('No se pudo actualizar el tiempo');
      }
    } finally {
      isFetching = false;
      if (elBtnRefresh) elBtnRefresh.classList.remove('is-loading');
    }
  }

  function initTabs() {
    const tabButtons = document.querySelectorAll('.nav-item-link');
    const tabPanes = document.querySelectorAll('.tab-pane');
    const navBar = document.getElementById('liquid-glass-nav');

    function switchTab(target) {
      if (navigator.vibrate) navigator.vibrate(6);

      tabButtons.forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.tab === target);
      });

      tabPanes.forEach((pane) => {
        const isTarget = pane.id === `pane-${target}`;
        if (isTarget && !pane.classList.contains('active')) {
          pane.style.opacity = '0';
          pane.style.transform = 'translateY(8px)';
          pane.classList.add('active');
          void pane.offsetHeight;
          requestAnimationFrame(() => {
            pane.style.transition = 'opacity 0.3s cubic-bezier(0.25, 1, 0.5, 1), transform 0.3s cubic-bezier(0.25, 1, 0.5, 1)';
            pane.style.opacity = '1';
            pane.style.transform = 'translateY(0)';
          });
        } else if (!isTarget) {
          pane.classList.remove('active');
          pane.style.transition = '';
          pane.style.opacity = '';
          pane.style.transform = '';
        }
      });

      if (navBar) {
        navBar.style.transition = 'transform 0.14s ease-out';
        navBar.style.transform = 'scale(0.97)';
        setTimeout(() => {
          navBar.style.transition = 'transform 0.38s cubic-bezier(0.34, 1.56, 0.64, 1)';
          navBar.style.transform = 'scale(1)';
        }, 95);
      }

      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.tab) switchTab(btn.dataset.tab);
      });
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('Service Worker no registrado:', err);
      });
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (window.WeatherCanvas && document.getElementById('weather-canvas')) {
      weatherCanvas = new WeatherCanvas('weather-canvas', { responsive: true });
    }

    initTabs();

    // Renderizar inmediatamente los datos iniciales inyectados por Flask
    const initialTag = document.getElementById('initial-weather-data');
    if (initialTag && initialTag.textContent) {
      try {
        const initialData = JSON.parse(initialTag.textContent);
        renderWeather(initialData);
      } catch (e) {
        fetchWeather(false);
      }
    } else {
      fetchWeather(false);
    }

    if (elBtnRefresh) {
      elBtnRefresh.addEventListener('click', () => fetchWeather(true));
    }

    function cycleAdvice() {
      if (navigator.vibrate) navigator.vibrate(5);
      if (!elHeroAdvice || currentAdviceList.length <= 1) return;

      currentAdviceIndex = (currentAdviceIndex + 1) % currentAdviceList.length;
      const nextText = currentAdviceList[currentAdviceIndex];

      if (elHeroAdviceBtn) elHeroAdviceBtn.classList.add('is-changing');
      setTimeout(() => {
        elHeroAdvice.textContent = nextText;
        if (elHeroAdviceBtn) elHeroAdviceBtn.classList.remove('is-changing');
      }, 160);
    }

    if (elHeroAdviceBtn) elHeroAdviceBtn.addEventListener('click', cycleAdvice);

    // Actualización periódica cada 15 minutos
    setInterval(() => fetchWeather(false), AUTO_REFRESH_MS);

    // Si la madre vuelve a abrir la app tras más de 10 minutos, refrescar
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchTs > 10 * 60 * 1000) {
        fetchWeather(false);
      }
    });

    registerServiceWorker();
  });
})();
