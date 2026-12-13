(function () {
	'use strict';
	if (window.__bbConverterReady) return;
	window.__bbConverterReady = true;

	function addStyles() {
		if (document.getElementById('bb_converter_styles')) return;
		const style = document.createElement('style');
		style.id = 'bb_converter_styles';
		style.textContent = `
#bb_converter_button {
	display: flex;
	align-items: center;
	gap: 4px;
	height: 100%;
	padding: 0 8px;
	border: 0;
	background: none;
	color: inherit;
	font: inherit;
	cursor: pointer;
}
#bb_converter_button:hover,
#bb_converter_button:focus-visible {
	background: rgba(255, 255, 255, .08);
	outline: none;
}
#bb_converter_overlay {
	position: fixed;
	inset: 0;
	z-index: 100000;
	display: flex;
	align-items: stretch;
	justify-content: center;
	background: rgba(0, 0, 0, .72);
	padding: max(8px, env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left));
}
#bb_converter_overlay[hidden] {
	display: none;
}
.bb_converter_dialog {
	display: flex;
	flex-direction: column;
	width: min(1100px, 100%);
	height: 100%;
	overflow: hidden;
	border: 1px solid rgba(255, 255, 255, .12);
	border-radius: 12px;
	background: #121418;
	box-shadow: 0 24px 80px rgba(0, 0, 0, .55);
}
.bb_converter_head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	flex: none;
	padding: 10px 12px;
	border-bottom: 1px solid rgba(255, 255, 255, .1);
	background: #171b21;
	color: #f1f4f8;
	font: 600 14px/1.2 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}
.bb_converter_close {
	min-height: 36px;
	padding: 0 14px;
	border: 1px solid rgba(255, 255, 255, .16);
	border-radius: 9px;
	background: rgba(255, 255, 255, .06);
	color: inherit;
	font: inherit;
	cursor: pointer;
}
.bb_converter_close:hover,
.bb_converter_close:focus-visible {
	background: rgba(255, 255, 255, .12);
	outline: none;
}
.bb_converter_dialog iframe {
	flex: 1;
	width: 100%;
	min-height: 0;
	border: 0;
	background: #0f1216;
}
@media (max-width: 700px) {
	#bb_converter_button .bb_converter_label {
		display: none;
	}
	#bb_converter_overlay {
		padding: 0;
	}
	.bb_converter_dialog {
		border-radius: 0;
		border: 0;
	}
}
`;
		document.head.appendChild(style);
	}

	function init() {
		const header = document.querySelector('header');
		if (!header || document.getElementById('bb_converter_button')) return;
		addStyles();

		const button = document.createElement('button');
		button.id = 'bb_converter_button';
		button.type = 'button';
		button.className = 'tool';
		button.title = 'Conversor de modelos';
		button.setAttribute('aria-label', 'Abrir conversor de modelos');
		button.innerHTML = '<i class="material-icons icon">swap_horiz</i><span class="bb_converter_label">Convertir</span>';

		const overlay = document.createElement('div');
		overlay.id = 'bb_converter_overlay';
		overlay.hidden = true;
		overlay.innerHTML = '<div class="bb_converter_dialog" role="dialog" aria-modal="true" aria-label="Conversor de modelos"><div class="bb_converter_head"><span>Conversor de modelos</span><button type="button" class="bb_converter_close">Cerrar</button></div><iframe title="Conversor de modelos" loading="lazy"></iframe></div>';
		document.body.appendChild(overlay);

		const iframe = overlay.querySelector('iframe');
		const closeButton = overlay.querySelector('.bb_converter_close');
		let loaded = false;
		let historyPushed = false;

		function open() {
			if (!loaded) {
				iframe.src = 'converter/index.html';
				loaded = true;
			}
			if (overlay.hidden) {
				try {
					history.pushState({bbConverter: true}, '');
					historyPushed = true;
				} catch (error) {
					historyPushed = false;
				}
			}
			overlay.hidden = false;
			closeButton.focus();
		}

		function close(fromPopState) {
			if (overlay.hidden) return;
			overlay.hidden = true;
			button.focus();
			if (!fromPopState && historyPushed) {
				historyPushed = false;
				try {
					if (history.state && history.state.bbConverter) history.back();
				} catch (error) {
				}
			} else {
				historyPushed = false;
			}
		}

		button.addEventListener('click', open);
		closeButton.addEventListener('click', close);
		overlay.addEventListener('click', event => {
			if (event.target === overlay) close(false);
		});
		window.addEventListener('keydown', event => {
			if (!overlay.hidden && event.key === 'Escape') close(false);
		});
		window.addEventListener('popstate', () => {
			if (!overlay.hidden && historyPushed) close(true);
		});
		window.addEventListener('message', event => {
			if (event && event.data && event.data.type === 'bb-converter-close') close(false);
		});
		const updateMenu = document.getElementById('update_menu');
		if (updateMenu && updateMenu.parentNode === header) header.insertBefore(button, updateMenu);
		else header.appendChild(button);
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', init);
	} else {
		init();
	}
})();
