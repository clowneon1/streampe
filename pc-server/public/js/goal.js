/**
 * Payment goal overlay. Reads only `widgets.goal` — its text style, canvas and
 * layout are its own and are never shared with the alert or leaderboard widget.
 */
(function () {
  let config = StorageHelper.getDefaultSettings();
  let ws = null;

  function hexToRgb(hex) {
    const match = (hex || '#0a0e17').match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i);
    if (match) return [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)];
    const shortMatch = (hex || '#0a0e17').match(/^#?([a-f\d])([a-f\d])([a-f\d])$/i);
    if (shortMatch) return [parseInt(shortMatch[1] + shortMatch[1], 16), parseInt(shortMatch[2] + shortMatch[2], 16), parseInt(shortMatch[3] + shortMatch[3], 16)];
    return [10, 14, 23];
  }

  function applyGoalSettings(newSettings) {
    if (newSettings && newSettings.widgets && newSettings.widgets.goal) {
      if (newSettings.widgets.goal.currentAmount === undefined && config?.widgets?.goal?.currentAmount !== undefined) {
        newSettings.widgets.goal.currentAmount = config.widgets.goal.currentAmount;
      }
    }
    config = StorageHelper.mergeWithDefaults(newSettings);
    const goal = config.widgets.goal;
    const root = document.documentElement;

    const [r, g, b] = hexToRgb(goal.style.backgroundColor);
    const bgOpacity = (goal.style.backgroundOpacity ?? 100) / 100;
    root.style.setProperty('--goal-bg-opacity', bgOpacity);
    root.style.setProperty('--goal-bg-color-rgba', `rgba(${r}, ${g}, ${b}, ${bgOpacity})`);

    root.style.setProperty('--goal-bar-opacity', (goal.style.barOpacity ?? 100) / 100);
    root.style.setProperty('--goal-bar-color', goal.style.barColor);
    root.style.setProperty('--goal-fill-color', goal.style.fillColor);
    root.style.setProperty('--goal-fill-color2', goal.style.fillColor2 || goal.style.fillColor);
    const isGradient = goal.style.useGradient !== false;
    const fillBg = isGradient
      ? `linear-gradient(90deg, ${goal.style.fillColor}, ${goal.style.fillColor2 || goal.style.fillColor})`
      : goal.style.fillColor;
    root.style.setProperty('--goal-fill-bg', fillBg);
    root.style.setProperty('--goal-use-gradient', isGradient ? '1' : '0');
    root.style.setProperty('--goal-bar-roundness', (goal.style.barRoundness ?? 40) + 'px');
    root.style.setProperty('--goal-accent-color', goal.style.accentColor);
    root.style.setProperty('--goal-bar-height', goal.style.barHeight + 'px');
    root.style.setProperty('--goal-border-radius', goal.style.borderRadius + 'px');
    root.style.setProperty('--goal-border-width', (goal.style.borderWidth ?? 1) + 'px');
    root.style.setProperty('--goal-padding', goal.style.padding + 'px');
    root.style.setProperty('--goal-width', goal.layout.width + 'px');
    root.style.setProperty('--goal-position-x', goal.layout.positionX);
    root.style.setProperty('--goal-position-y', goal.layout.positionY);
    const posX = goal.layout.positionX !== undefined ? goal.layout.positionX : 50;
    const posY = goal.layout.positionY !== undefined ? goal.layout.positionY : 50;
    root.style.setProperty('--goal-anchor-x', goal.layout.anchorX || (posX === 50 ? '-50%' : (posX < 50 ? '0%' : '-100%')));
    root.style.setProperty('--goal-anchor-y', goal.layout.anchorY || (posY === 50 ? '-50%' : (posY < 50 ? '0%' : '-100%')));
    root.style.setProperty('--goal-margin-x', goal.layout.marginX + 'px');
    root.style.setProperty('--goal-margin-y', goal.layout.marginY + 'px');
    root.style.setProperty('--goal-fill-effect', goal.style.effect || 'none');

    WidgetStyle.applyCssVars(root, WidgetStyle.toCssVars(goal.text, 'goal'));
    WidgetStyle.applyCssVars(root, CanvasPresets.toCssVars(goal.canvas));

    let customStyleEl = document.getElementById('custom-goal-css');
    if (!customStyleEl) {
      customStyleEl = document.createElement('style');
      customStyleEl.id = 'custom-goal-css';
      document.head.appendChild(customStyleEl);
    }
    customStyleEl.textContent = (goal.code.enableCustomCode !== false ? (goal.code.customCSS || '') : '');

    renderGoalWidget(goal);
    executeCustomJS(goal);
  }

  function executeCustomJS(goal) {
    if (goal.code.enableCustomCode === false || !goal.code.customJS || !goal.code.customJS.trim()) return;

    try {
      const rawCurrent = parseFloat(goal.currentAmount);
      const current = Number.isFinite(rawCurrent) ? rawCurrent : 0;
      const rawTarget = parseFloat(goal.targetAmount);
      const target = Number.isFinite(rawTarget) ? rawTarget : 5000;
      const rawPercent = target > 0 ? (current / target) * 100 : (current > 0 ? 100 : 0);
      const allowOverflow = !!goal.allowOverflow;
      const percent = allowOverflow
        ? Math.max(0, rawPercent)
        : Math.min(100, Math.max(0, rawPercent));

      const context = {
        title: goal.title,
        targetAmount: target,
        currentAmount: current,
        percent: percent,
        endDate: goal.endDate || '',
        config: goal
      };

      const fn = new Function('context', 'goalContainer', goal.code.customJS);
      fn(context, document.getElementById('goal-container'));
    } catch (err) {
      console.warn('[Goal] Custom JS execution error:', err);
    }
  }

  function renderGoalWidget(goal) {
    const container = document.getElementById('goal-container');
    if (!container) return;

    if (goal.enabled === false) {
      container.innerHTML = '';
      return;
    }

    const rawCurrent = parseFloat(goal.currentAmount);
    const current = Number.isFinite(rawCurrent) ? rawCurrent : 0;
    const rawTarget = parseFloat(goal.targetAmount);
    const target = Number.isFinite(rawTarget) ? rawTarget : 5000;
    const rawPercent = target > 0 ? (current / target) * 100 : (current > 0 ? 100 : 0);
    const allowOverflow = !!goal.allowOverflow;
    const percentNum = allowOverflow
      ? Math.max(0, rawPercent)
      : Math.min(100, Math.max(0, rawPercent));
    const percent = percentNum.toFixed(1);

    const formattedCurrent = `₹${current.toLocaleString('en-IN')}`;
    const formattedTarget = `₹${target.toLocaleString('en-IN')}`;

    const context = {
      title: goal.title,
      targetAmount: formattedTarget,
      currentAmount: formattedCurrent,
      formattedTarget: formattedTarget,
      formattedCurrent: formattedCurrent,
      target: target,
      current: current,
      percent: `${percent}%`,
      percentage: percent,
      endDate: goal.endDate || '',
      subtitle: goal.subtitleTemplate ? TemplateEngine.render(goal.subtitleTemplate, { currentAmount: formattedCurrent, targetAmount: formattedTarget, percent: `${percent}%` }) : ''
    };

    const goalTitle = TemplateEngine.render(goal.text.titleTemplate || goal.title || 'Payment Goal', context);
    context.title = goalTitle; // Use the rendered title for custom HTML

    if (goal.code && goal.code.enableCustomCode !== false) {
      container.innerHTML = (typeof goal.code.customHTML === 'string' && goal.code.customHTML)
        ? TemplateEngine.render(goal.code.customHTML, context)
        : '';
      return;
    }

    const barFillWidth = Math.min(100, Math.max(0, rawPercent)).toFixed(1);

    container.innerHTML = `
      <div class="goal-card">
        <div class="goal-header">
          <div class="goal-title-group">
            <div class="goal-title">${TemplateEngine.escapeHtml(goalTitle)}</div>
            ${goal.subtitleTemplate ? `<div class="goal-subtitle">${TemplateEngine.escapeHtml(TemplateEngine.render(goal.subtitleTemplate, context))}</div>` : ''}
          </div>
          ${goal.endDate ? `<div class="goal-end-date">Ends: ${TemplateEngine.escapeHtml(goal.endDate)}</div>` : ''}
        </div>
        <div class="goal-bar-wrapper">
          <div class="goal-bar-fill effect-${goal.style.effect || 'none'}" style="width: ${barFillWidth}%;"></div>
          <div class="goal-bar-text">
            <span>${formattedCurrent} (${percent}%)</span>
            <span>${formattedTarget}</span>
          </div>
        </div>
      </div>
    `;
  }

  function connectWebSocket() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${protocol}//${window.location.host}/obs`);
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'SETTINGS_UPDATED' && msg.payload) applyGoalSettings(msg.payload);
        else if (msg.type === 'config' && msg.config) applyGoalSettings(msg.config);
      } catch (e) {
        console.warn('[Goal] WS parse error:', e);
      }
    };
    ws.onclose = () => setTimeout(connectWebSocket, 3000);
  }

  window.addEventListener('message', (event) => {
    if (event.data && (event.data.type === 'SETTINGS_UPDATED' || event.data.type === 'config')) {
      const payload = event.data.payload || event.data.config;
      if (payload) applyGoalSettings(payload);
    }
  });

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      applyGoalSettings(await StorageHelper.loadServer());
    } catch (e) { /* keep defaults */ }
    connectWebSocket();
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'OVERLAY_READY', widget: 'goal' }, '*');
    }
  });
})();
