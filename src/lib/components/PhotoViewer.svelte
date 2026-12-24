<script lang="ts">
  import { selectedPhoto } from '../stores/appState';
  import { assetUrl } from '../engine/url';

  function close() {
    selectedPhoto.set(null);
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') close();
  }

  function noContextMenu(e: Event) {
    e.preventDefault();
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if $selectedPhoto}
  <div class="viewer" onclick={close} onkeydown={onKeydown} role="button" tabindex="-1" aria-label="Cerrar visor de fotos">
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="frame" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => e.stopPropagation()}>
      <div class="frame-header">
        <span>./{$selectedPhoto.filename}</span>
        <button onclick={close}>[ESC] volver al árbol</button>
      </div>
      <div class="image-wrap">
        {#if $selectedPhoto.type === 'video'}
          <!-- svelte-ignore a11y_media_has_caption -->
          <!-- svelte-ignore a11y_autoplay -->
          <video
            src={assetUrl($selectedPhoto.original)}
            controls
            autoplay
            playsinline
            draggable="false"
            controlslist="nodownload noplaybackrate"
            oncontextmenu={noContextMenu}
          ></video>
        {:else}
          <img
            src={assetUrl($selectedPhoto.original)}
            alt={$selectedPhoto.filename}
            draggable="false"
            oncontextmenu={noContextMenu}
          />
        {/if}
      </div>
      <div class="frame-footer">
        {$selectedPhoto.width}×{$selectedPhoto.height}px
        {#if $selectedPhoto.type === 'video'}
          · {$selectedPhoto.durationSeconds.toFixed(1)}s
        {:else}
          · {$selectedPhoto.avgColor}
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .viewer {
    position: fixed;
    inset: 0;
    background: rgba(2, 5, 4, 0.92);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 80;
    animation: fade 0.18s ease-out;
  }
  .frame {
    width: min(92vw, 1100px);
    max-height: 90vh;
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border-bright);
    background: var(--bg-panel);
    box-shadow: 0 0 40px rgba(61, 220, 132, 0.08);
  }
  .frame-header,
  .frame-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.6em 1em;
    font-size: 0.75rem;
    color: var(--text-dim);
    border-bottom: 1px solid var(--border);
  }
  .frame-footer {
    border-top: 1px solid var(--border);
    border-bottom: none;
  }
  .image-wrap {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: auto;
    padding: 1rem;
    background: #000;
  }
  img,
  video {
    max-width: 100%;
    max-height: 72vh;
    object-fit: contain;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
</style>
