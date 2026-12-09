async function loadGeoJsonLayer(filePath, layerLabel) {
  const response = await fetch(filePath);
  if (!response.ok) throw new Error(`Failed to load ${filePath} (HTTP ${response.status})`);

  const data = await response.json();
  if (!data || !Array.isArray(data.features)) throw new Error(`Invalid GeoJSON in ${filePath}`);

  const layerGroup = L.layerGroup();
  const layerItems = [];
  let markerCount = 0;

  data.features.forEach((feature) => {
    const latlng = getFeatureLatLng(feature);
    if (!latlng) return;

    const props = feature.properties || {};
    const name = getFeatureName(props);
    const rawDescriptionHtml = getFeatureDescription(props);
    const descriptionText = stripHtml(rawDescriptionHtml);

    const marker = L.marker(latlng, { icon: createMarkerIcon(name) });
    // Map17: temporary overlapping-marker drag V4
    let map17Selection = null;

    function map17MarkerRects(m) {
      const el = m.getElement();
      if (!el || !map.hasLayer(m)) return [];
      const parts = [...el.querySelectorAll('img, .custom-marker-label')];
      return (parts.length ? parts : [el]).map(part => part.getBoundingClientRect())
        .filter(r => r.width > 0 && r.height > 0);
    }

    function map17OverlapCount(activeMarker = marker) {
      const own = map17MarkerRects(activeMarker);
      if (!own.length) return 0;
      return searchableItems.reduce((count, item) => {
        const other = item.marker;
        if (!other || other === marker) return count;
        const overlap = map17MarkerRects(other).some(b => own.some(a =>
          a.left < b.right && a.right > b.left &&
          a.top < b.bottom && a.bottom > b.top));
        return count + (overlap ? 1 : 0);
      }, 0);
    }

    function map17RefreshNotice(s) {
      if (map17Selection !== s || !s.proxy || !s.notice) return;
      const count = map17OverlapCount(s.proxy);
      if (!count) {
        s.notice.style.display = 'none';
        if (s.blink) { s.blink.cancel(); s.blink = null; }
        return;
      }
      s.notice.textContent = count === 1
        ? 'קיימת נקודה נוספת מתחתי — ניתן לגרור אותי.'
        : `קיימות ${count} נקודות נוספות מתחתי או בסמוך אליי — ניתן לגרור אותי.`;
      s.notice.style.display = '';
      if (!s.blink) {
        s.blink = s.notice.animate([
          { opacity: 1, offset: 0, easing: 'steps(1,end)' },
          { opacity: 0, offset: 0.5, easing: 'steps(1,end)' },
          { opacity: 1, offset: 1 }
        ], { duration: 1000, iterations: Infinity });
      }
    }

    function map17ScheduleNotice(s) {
      if (s.noticeFrame != null) return;
      s.noticeFrame = requestAnimationFrame(() => {
        s.noticeFrame = null;
        map17RefreshNotice(s);
      });
    }

    function map17RemoveProxy(s, resetPopup) {
      if (s.noticeFrame != null) {
        cancelAnimationFrame(s.noticeFrame);
        s.noticeFrame = null;
      }
      if (s.blink) { s.blink.cancel(); s.blink = null; }
      if (s.moveEnd) { map.off('moveend', s.moveEnd); s.moveEnd = null; }
      if (s.proxy) {
        s.proxy.off('dragend', s.dragEnd);
        s.proxy.off('drag', s.dragMove);
        if (s.proxy.dragging) s.proxy.dragging.disable();
        map.removeLayer(s.proxy);
        s.proxy = null;
      }
      if (s.hiddenIcon) {
        s.hiddenIcon.style.visibility = s.oldVisibility;
        s.hiddenIcon = null;
      }
      if (s.notice) { s.notice.remove(); s.notice = null; }
      if (resetPopup && marker.isPopupOpen()) {
        s.popup.setLatLng(marker.getLatLng());
      }
    }

    function map17EnableOverlap(s) {
      if (map17Selection !== s || s.proxy || !marker.isPopupOpen() || !map.hasLayer(marker)) return;
      const count = map17OverlapCount();
      if (!count) return;
      const content = s.popup.getElement()?.querySelector('.leaflet-popup-content');
      const originalIcon = marker.getElement();
      if (!content || !originalIcon) return;
      // A separate, transient marker avoids moving a member of MarkerCluster.
      // The source marker, searchableItems and GeoJSON coordinates never change.
      try {
        s.proxy = L.marker(marker.getLatLng(), {
          icon: marker.options.icon,
          draggable: true,
          zIndexOffset: s.originalZ + 100001,
          bubblingMouseEvents: false,
          keyboard: false,
          title: 'גרירה'
        }).addTo(map);
        const proxyIcon = s.proxy.getElement();
        if (!proxyIcon) throw new Error('Temporary marker icon unavailable');
        const label = proxyIcon.querySelector('.custom-marker-label');
        if (label) {
          label.style.backgroundColor = '#fff';
          label.style.boxShadow = '0 0 0 3px #fff';
        }
        s.hiddenIcon = originalIcon;
        s.oldVisibility = originalIcon.style.visibility;
        originalIcon.style.visibility = 'hidden';
        s.dragEnd = () => {
          if (map17Selection === s && s.proxy && marker.isPopupOpen()) {
            s.popup.setLatLng(s.proxy.getLatLng());
            map17ScheduleNotice(s);
          }
        };
        s.proxy.on('dragend', s.dragEnd);
        s.dragMove = () => map17ScheduleNotice(s);
        s.proxy.on('drag', s.dragMove);
        s.moveEnd = () => map17ScheduleNotice(s);
        map.on('moveend', s.moveEnd);
        s.notice = document.createElement('div');
        s.notice.dir = 'rtl';
        s.notice.style.cssText = [
          'position:absolute', 'bottom:calc(100% + 5px)', 'left:50%',
          'transform:translateX(-50%)', 'width:max-content',
          'max-width:min(290px,calc(100vw - 24px))', 'box-sizing:border-box',
          'padding:4px 6px', 'margin:0', 'border:1px solid #d99a20',
          'border-radius:5px', 'background:#fff3cd', 'color:#664d03',
          'font:500 13px/1.35 Arial,sans-serif', 'text-align:center',
          'white-space:normal', 'pointer-events:none'
        ].join(';');
        // A separate visual box outside the popup content wrapper.
        s.popup.getElement().appendChild(s.notice);
        map17RefreshNotice(s);
      } catch (err) {
        map17RemoveProxy(s, false);
        console.error('Map17 temporary marker:', err);
      }
    }

    marker.on('popupopen', function (e) {
      if (map17Selection) return;
      const s = {popup: e.popup, originalZ: marker.options.zIndexOffset || 0};
      map17Selection = s;
      marker.setZIndexOffset(s.originalZ + 100000);
      s.zoomStart = () => map17RemoveProxy(s, true);
      s.zoomEnd = () => requestAnimationFrame(() => map17EnableOverlap(s));
      map.on('zoomstart', s.zoomStart);
      map.on('zoomend', s.zoomEnd);
      map17EnableOverlap(s);
    });
    marker.on('popupclose', function () {
      const s = map17Selection;
      if (!s) return;
      map17Selection = null;
      map.off('zoomstart', s.zoomStart);
      map.off('zoomend', s.zoomEnd);
      map17RemoveProxy(s, false);
      // Reset the popup anchor too, for a later reopening.
      s.popup.setLatLng(marker.getLatLng());
      marker.setZIndexOffset(s.originalZ);
    });

    marker.bindPopup(function () {
      if (!marker._cachedPopupHtml) {
        const descriptionHtml = normalizeDescriptionHtml(rawDescriptionHtml);
        marker._cachedPopupHtml = buildStandardPopupHtml(name, descriptionHtml);
      }
      return marker._cachedPopupHtml;
    }, {
      maxWidth: 340,
      minWidth: 220
    });

    layerGroup.addLayer(marker);
    allBounds.push([latlng.lat, latlng.lng]);
    markerCount++;

    const searchText = `${name} ${descriptionText} ${layerLabel}`;
    const itemObj = {
      name,
      layerLabel,
      lat: latlng.lat,
      lon: latlng.lng,
      marker,
      props,
      rawDescriptionHtml,
      descriptionText,
      searchText,
      searchTextLower: searchText.toLowerCase()
    };

    searchableItems.push(itemObj);
    layerItems.push(itemObj);
  });

  return { layer: layerGroup, count: markerCount, label: layerLabel, items: layerItems };
}

function buildLayerList() {
  layersListEl.innerHTML = '';

  Object.values(layerRegistry).forEach(layerInfo => {
    const block = document.createElement('div');
    block.className = 'layer-block';
    block.innerHTML = `<div class="layer-items open"></div>`;

    const itemsDiv = block.querySelector('.layer-items');

    function openItem(item) {
      ensureLayerVisible(layerInfo.label);
      map.setView([item.lat, item.lon], DEFAULT_ZOOM_ON_SEARCH);
      item.marker.openPopup();
    }

    const titleRow = typeof buildPartialPointsTitleRow === 'function'
      ? buildPartialPointsTitleRow(layerInfo.items.length, itemsDiv)
      : document.createElement('div');

    if (!titleRow.textContent) {
      titleRow.textContent = `נקודות במפה (${layerInfo.items.length})`;
    }

    block.insertBefore(titleRow, itemsDiv);

    if (typeof buildLayerItemsStickyHeader === 'function') {
      itemsDiv.appendChild(buildLayerItemsStickyHeader());
    }

    const groups = new Map();

    layerInfo.items.forEach(item => {
      const fields = typeof getLayerItemFields === 'function'
        ? getLayerItemFields(item)
        : { number: item.name || '', displayName: '' };

      const key = fields.number || item.name || `__item_${groups.size}`;

      if (!groups.has(key)) {
        groups.set(key, {
          number: fields.number || item.name || '',
          displayName: fields.displayName || '',
          items: []
        });
      }

      const group = groups.get(key);
      if (!group.displayName && fields.displayName) group.displayName = fields.displayName;
      group.items.push(item);
    });

    groups.forEach(group => {
      if (group.items.length === 1 || typeof buildLayerGroupSummaryRowElement !== 'function') {
        const row = typeof buildLayerItemRowElement === 'function'
          ? buildLayerItemRowElement(group.items[0])
          : document.createElement('div');

        if (!row.textContent) row.textContent = group.items[0].name || '';
        row.addEventListener('click', () => openItem(group.items[0]));
        itemsDiv.appendChild(row);
        return;
      }

      const detailsDiv = document.createElement('div');
      detailsDiv.className = 'layer-group-details';

      group.items.forEach(item => {
        const row = buildLayerItemRowElement(item, { detail: true });
        row.addEventListener('click', () => openItem(item));
        detailsDiv.appendChild(row);
      });

      const summaryRow = buildLayerGroupSummaryRowElement(group, () => {
        detailsDiv.classList.toggle('open');
        return detailsDiv.classList.contains('open');
      });

      itemsDiv.appendChild(summaryRow);
      itemsDiv.appendChild(detailsDiv);
    });

    layersListEl.appendChild(block);
  });

  if (typeof initLayersPanelMasterToggle === 'function') {
    initLayersPanelMasterToggle('partial-list');
  }
}

async function initMap() {
  try {
    const results = await Promise.allSettled(
      GEOJSON_FILES.map(item => loadGeoJsonLayer(item.file, item.label))
    );

    let statusLines = [];

    results.forEach((result, index) => {
      const item = GEOJSON_FILES[index];

      if (result.status === 'fulfilled') {
        const layerInfo = result.value;
        overlays[item.label] = layerInfo.layer;
        layerRegistry[item.label] = layerInfo;

        if (item.visible) layerInfo.layer.addTo(map);

        totalMarkers += layerInfo.count;
        loadedLayers++;
        statusLines.push(`${item.label}: ${layerInfo.count} נקודות`);
      } else {
        statusLines.push(`${item.label}: שגיאה`);
        console.error(`Layer load failed: ${item.file}`, result.reason);
      }
    });

    buildLayerList();

    if (typeof initHeaderWorldZoomButton === 'function') {
      initHeaderWorldZoomButton(map, 'worldZoomBtn');
      setWorldZoomBounds(allBounds);
      setWorldZoomButtonEnabled(true);
    }

    layersPanel.classList.add('open');

    fitIsraelView();

    setStatus(`נטענו ${loadedLayers} שכבות\nסה"כ ${totalMarkers} נקודות\n\n${statusLines.join('\n')}`);
  } catch (err) {
    console.error(err);
    setStatus('שגיאה כללית בטעינת השכבות');
    alert('שגיאה בטעינת השכבות: ' + err.message);
  }
}
