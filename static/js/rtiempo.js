(function () {
  'use strict';

  const ICONS_BASE = '/static/img/weather_icons/';
  const FROG_BASE = '/static/img/frog/';
  const LOCATION_STORAGE_KEY = 'rtiempo.saved-locations.v1';
  const AUTO_REFRESH_MS = 15 * 60 * 1000;

  const PREVIEW_MASCOT_STATES = {
    clear: { day: 'sol', night: 'noche' },
    'partly-cloudy': { day: 'sol', night: 'noche' },
    cloudy: { day: 'nublado', night: 'noche' },
    rain: { day: 'lluvia', night: 'lluvia' },
    'heavy-rain': { day: 'lluvia', night: 'lluvia' },
    thunderstorm: { day: 'tormenta', night: 'tormenta' },
    snow: { day: 'nieve', night: 'nieve' },
    fog: { day: 'niebla', night: 'niebla' }
  };

  const MASCOT_IMAGES = {
    sol: 'ranita_normal.png',
    noche: 'ranita_noche.png',
    nublado: 'ranita_normal.png',
    lluvia: 'ranita_lluvia.png',
    tormenta: 'ranita_lluvia.png',
    nieve: 'ranita_nieve.png',
    niebla: 'ranita_normal.png'
  };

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
  let lastFetchTs = Date.now();
  let currentAdviceList = [];
  let currentAdviceIndex = 0;
  let liveWeatherTheme = { condition: 'clear-day', isDay: true };
  let liveMascot = { image: 'ranita_normal.png', state: 'nublado' };
  let previewTheme = null;
  let activeLocation = null;
  let savedLocations = [];
  let searchResults = [];
  let weatherRequestSequence = 0;
  let locationSelectionSequence = 0;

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

  function normalizeLocation(location) {
    if (!location || typeof location !== 'object') return null;

    const latitude = Number(location.latitude);
    const longitude = Number(location.longitude);
    const name = String(location.name || '').trim();
    const admin1 = String(location.admin1 || '').trim();
    const country = String(location.country || '').trim();
    const displayName = String(location.display_name || [name, admin1, country].filter(Boolean).join(', ')).trim();

    if (
      !name ||
      !displayName ||
      displayName.length > 120 ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return null;
    }

    return {
      id: String(location.id || `${latitude.toFixed(5)},${longitude.toFixed(5)}`),
      name,
      admin1,
      country,
      display_name: displayName,
      latitude,
      longitude
    };
  }

  function locationKey(location) {
    return `${location.latitude.toFixed(4)},${location.longitude.toFixed(4)}`;
  }

  function loadSavedLocations() {
    const stored = window.localStorage.getItem(LOCATION_STORAGE_KEY);
    if (!stored) return [];

    try {
      const parsed = JSON.parse(stored);
      if (!Array.isArray(parsed)) {
        console.warn('La lista de localidades guardadas no tiene un formato válido.');
        return [];
      }

      const uniqueLocations = new Map();
      parsed.forEach((item) => {
        const location = normalizeLocation(item);
        if (location && !uniqueLocations.has(locationKey(location))) {
          uniqueLocations.set(locationKey(location), location);
        }
      });
      return Array.from(uniqueLocations.values());
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      console.warn('No se pudo interpretar la lista de localidades guardadas:', error);
      return [];
    }
  }

  function saveSavedLocations() {
    try {
      window.localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(savedLocations));
      return true;
    } catch (error) {
      console.warn('No se pudieron guardar las localidades:', error);
      showToast('No se pudieron guardar las localidades en este dispositivo');
      return false;
    }
  }

  function createLocationText(location) {
    const text = document.createElement('span');
    text.className = 'location-row-text';

    const name = document.createElement('strong');
    name.textContent = location.name;
    text.appendChild(name);

    const details = [location.admin1, location.country].filter(Boolean).join(', ');
    if (details) {
      const subtitle = document.createElement('small');
      subtitle.textContent = details;
      text.appendChild(subtitle);
    }

    return text;
  }

  function renderSearchResults() {
    const container = document.getElementById('location-search-results');
    if (!container) return;
    container.innerHTML = '';

    searchResults.forEach((location) => {
      const row = document.createElement('div');
      row.className = 'location-result';

      const text = createLocationText(location);
      row.appendChild(text);

      const isSaved = savedLocations.some((saved) => locationKey(saved) === locationKey(location));
      const addButton = document.createElement('button');
      addButton.type = 'button';
      addButton.className = 'location-row-button';
      addButton.textContent = isSaved ? 'Añadida' : 'Añadir';
      addButton.disabled = isSaved;
      addButton.setAttribute('aria-label', `${isSaved ? 'Localidad ya guardada' : 'Añadir'} ${location.display_name}`);
      addButton.addEventListener('click', () => {
        if (isSaved) return;
        savedLocations.push(location);
        if (!saveSavedLocations()) {
          savedLocations.pop();
          return;
        }
        renderSavedLocations();
        searchResults = [];
        const searchPanel = document.getElementById('location-search-panel');
        const searchInput = document.getElementById('location-query');
        const searchStatus = document.getElementById('location-search-status');
        if (searchPanel) searchPanel.open = false;
        if (searchInput) searchInput.value = '';
        if (searchStatus) searchStatus.textContent = '';
        renderSearchResults();
        showToast(`${location.name} añadida a tus ubicaciones`);
      });
      row.appendChild(addButton);
      container.appendChild(row);
    });
  }

  function renderSavedLocations() {
    const container = document.getElementById('saved-locations');
    const homeButton = document.getElementById('location-home');
    if (!container) return;

    if (homeButton) {
      homeButton.classList.toggle('active', activeLocation === null);
      homeButton.setAttribute('aria-pressed', activeLocation === null ? 'true' : 'false');
    }

    container.innerHTML = '';
    if (savedLocations.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'location-empty';
      empty.textContent = 'Todavía no has guardado otras localidades.';
      container.appendChild(empty);
      return;
    }

    savedLocations.forEach((location) => {
      const row = document.createElement('div');
      row.className = 'location-saved-item';

      const selectButton = document.createElement('button');
      selectButton.type = 'button';
      selectButton.className = 'location-row location-select';
      const isActive = activeLocation !== null && locationKey(activeLocation) === locationKey(location);
      selectButton.classList.toggle('active', isActive);
      selectButton.setAttribute('aria-pressed', isActive ? 'true' : 'false');

      const icon = document.createElement('span');
      icon.className = 'location-row-icon';
      icon.innerHTML = '<i class="fa-solid fa-location-dot" aria-hidden="true"></i>';
      selectButton.appendChild(icon);
      selectButton.appendChild(createLocationText(location));

      const action = document.createElement('span');
      action.className = 'location-row-action';
      action.textContent = isActive ? 'Seleccionada' : 'Ver tiempo';
      selectButton.appendChild(action);
      selectButton.addEventListener('click', () => selectLocation(location));
      row.appendChild(selectButton);

      const removeButton = document.createElement('button');
      removeButton.type = 'button';
      removeButton.className = 'location-row-button remove';
      removeButton.setAttribute('aria-label', `Eliminar ${location.display_name}`);
      removeButton.title = `Eliminar ${location.display_name}`;
      removeButton.innerHTML = '<i class="fa-solid fa-trash-can" aria-hidden="true"></i>';
      removeButton.addEventListener('click', () => {
        const index = savedLocations.findIndex((saved) => locationKey(saved) === locationKey(location));
        if (index < 0) return;
        const [removedLocation] = savedLocations.splice(index, 1);
        if (!saveSavedLocations()) {
          savedLocations.splice(index, 0, removedLocation);
          return;
        }
        renderSavedLocations();
        renderSearchResults();
      });
      row.appendChild(removeButton);
      container.appendChild(row);
    });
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

  function applyMascot(image, state) {
    if (!elFrogMascot) return;
    elFrogMascot.src = `${FROG_BASE}${encodeURIComponent(image)}`;
    elFrogMascot.dataset.state = state;
  }

  function applyPreviewMascot(condition, isDay) {
    const period = isDay ? 'day' : 'night';
    const state = PREVIEW_MASCOT_STATES[condition][period];
    applyMascot(MASCOT_IMAGES[state], state);
  }

  function syncWeatherPreview(condition, isDay) {
    const baseCondition = condition.replace(/-(day|night)$/, '');
    const period = isDay ? 'day' : 'night';

    document.querySelectorAll('[data-weather-condition]').forEach((button) => {
      const selected = button.dataset.weatherCondition === baseCondition;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });

    document.querySelectorAll('[data-weather-period]').forEach((button) => {
      const selected = button.dataset.weatherPeriod === period;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });
  }

  function resetWeatherPreview() {
    previewTheme = null;
    applyTheme(liveWeatherTheme.condition, liveWeatherTheme.isDay);
    applyMascot(liveMascot.image, liveMascot.state);
    syncWeatherPreview(liveWeatherTheme.condition, liveWeatherTheme.isDay);
  }

  function initWeatherPreview() {
    const preview = document.getElementById('weather-preview');
    if (!preview) return;

    function showPreview() {
      const condition = `${previewTheme.condition}-${previewTheme.isDay ? 'day' : 'night'}`;
      applyTheme(condition, previewTheme.isDay);
      applyPreviewMascot(previewTheme.condition, previewTheme.isDay);
      syncWeatherPreview(condition, previewTheme.isDay);
    }

    preview.querySelectorAll('[data-weather-period]').forEach((button) => {
      button.addEventListener('click', () => {
        previewTheme = previewTheme || {
          condition: liveWeatherTheme.condition.replace(/-(day|night)$/, ''),
          isDay: liveWeatherTheme.isDay
        };
        previewTheme.isDay = button.dataset.weatherPeriod === 'day';
        showPreview();
      });
    });

    preview.querySelectorAll('[data-weather-condition]').forEach((button) => {
      button.addEventListener('click', () => {
        previewTheme = previewTheme || {
          condition: liveWeatherTheme.condition.replace(/-(day|night)$/, ''),
          isDay: liveWeatherTheme.isDay
        };
        previewTheme.condition = button.dataset.weatherCondition;
        showPreview();
      });
    });

    const resetButton = preview.querySelector('[data-weather-reset]');
    if (resetButton) {
      resetButton.addEventListener('click', resetWeatherPreview);
    }
  }

  async function selectLocation(location) {
    const selectionId = ++locationSelectionSequence;
    const previousLocation = activeLocation;
    activeLocation = location;
    resetWeatherPreview();
    renderSavedLocations();

    const succeeded = await fetchWeather(false, location);
    if (selectionId !== locationSelectionSequence) return;
    if (succeeded === false) {
      activeLocation = previousLocation;
      renderSavedLocations();
      showToast(`No se pudo cargar el tiempo de ${location ? location.name : 'Vitoria-Gasteiz'}`);
      return;
    }

    const todayTab = document.getElementById('tab-btn-hoy');
    if (todayTab) todayTab.click();
  }

  function initLocations() {
    savedLocations = loadSavedLocations();
    renderSavedLocations();

    const form = document.getElementById('location-search-form');
    const input = document.getElementById('location-query');
    const status = document.getElementById('location-search-status');
    const searchButton = document.getElementById('location-search-button');
    const homeButton = document.getElementById('location-home');

    if (homeButton) {
      homeButton.addEventListener('click', () => selectLocation(null));
    }
    if (!form || !input || !status || !searchButton) return;

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const query = input.value.trim();
      if (query.length < 2) {
        status.textContent = 'Escribe al menos 2 caracteres para buscar.';
        return;
      }

      status.textContent = 'Buscando localidades…';
      searchButton.disabled = true;
      searchResults = [];
      renderSearchResults();

      try {
        const response = await fetch(`/api/locations/search?q=${encodeURIComponent(query)}`);
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || `HTTP ${response.status}`);
        }

        searchResults = Array.isArray(data.results)
          ? data.results.map(normalizeLocation).filter(Boolean)
          : [];
        renderSearchResults();
        status.textContent = searchResults.length
          ? `Se encontraron ${searchResults.length} localidades.`
          : 'No se encontraron localidades con ese nombre.';
      } catch (error) {
        console.warn('Error buscando localidades:', error);
        status.textContent = error.message || 'No se pudo completar la búsqueda.';
      } finally {
        searchButton.disabled = false;
      }
    });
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

    liveWeatherTheme = {
      condition: data.condition || 'clear-day',
      isDay: typeof data.is_day === 'boolean' ? data.is_day : !(data.condition || '').includes('night')
    };
    if (!previewTheme) {
      applyTheme(liveWeatherTheme.condition, liveWeatherTheme.isDay);
      syncWeatherPreview(liveWeatherTheme.condition, liveWeatherTheme.isDay);
    }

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

    if (data.mascot_image) {
      liveMascot = {
        image: data.mascot_image,
        state: data.mascot_state || 'nublado'
      };
      if (!previewTheme) {
        applyMascot(liveMascot.image, liveMascot.state);
      }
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

  async function fetchWeather(forceRefresh = false, location = activeLocation) {
    const requestId = ++weatherRequestSequence;

    if (elBtnRefresh) elBtnRefresh.classList.add('is-loading');

    try {
      const endpoint = forceRefresh ? '/api/weather/refresh' : '/api/weather';
      const options = forceRefresh ? { method: 'POST' } : { method: 'GET' };
      const query = location
        ? `?${new URLSearchParams({
            latitude: String(location.latitude),
            longitude: String(location.longitude),
            city: location.display_name
          })}`
        : '';
      const res = await fetch(`${endpoint}${query}`, options);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (requestId !== weatherRequestSequence) return null;
      renderWeather(data);
      lastFetchTs = Date.now();

      if (forceRefresh) {
        showToast(data.offline ? 'Sin conexión con Open-Meteo' : 'Tiempo actualizado');
      }
      return true;
    } catch (err) {
      if (requestId !== weatherRequestSequence) return null;
      console.warn('Error obteniendo el tiempo:', err);
      if (elStatusDot) elStatusDot.classList.remove('connected');
      if (forceRefresh) {
        showToast('No se pudo actualizar el tiempo');
      }
      return false;
    } finally {
      if (requestId === weatherRequestSequence && elBtnRefresh) {
        elBtnRefresh.classList.remove('is-loading');
      }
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
    initWeatherPreview();
    initLocations();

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
