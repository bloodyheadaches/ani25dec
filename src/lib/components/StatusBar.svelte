<script lang="ts">
  import { hoveredPhoto, loadProgress, photoCount } from '../stores/appState';
</script>

<div class="status-bar">
  <span class="segment">%xmaslovevault%</span>
  <span class="divider">│</span>
  <span class="segment">
    {#if $loadProgress.ready}
      {$photoCount}.entidades
    {:else}
      cargando: {$loadProgress.loaded}/{$loadProgress.total || '?'}
    {/if}
  </span>
  <span class="divider">│</span>
  <span class="segment">Te amo con el alma, gracias por estos momentos. A por muchisimos mas mor ^^</span>
  <span class="spacer"></span>
  <span class="segment hover-segment">
    {#if $hoveredPhoto}
      > {$hoveredPhoto.filename}
    {:else}
      > ---
    {/if}
  </span>
</div>

<style>
  .status-bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    align-items: center;
    gap: 0.6em;
    padding: 0.5em 1em;
    font-size: 0.72rem;
    letter-spacing: 0.02em;
    color: var(--text-dim);
    background: linear-gradient(to top, rgba(0, 0, 0, 0.55), transparent);
    border-top: 1px solid var(--border);
    z-index: 20;
    white-space: nowrap;
    overflow: hidden;
  }
  .segment {
    color: var(--text-dim);
  }
  .divider {
    color: var(--border);
  }
  .spacer {
    flex: 1;
  }
  .hover-segment {
    color: var(--accent);
    text-overflow: ellipsis;
    overflow: hidden;
    max-width: 40ch;
  }
</style>
