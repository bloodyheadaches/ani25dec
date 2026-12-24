<script lang="ts">
  import TreeCanvas from './TreeCanvas.svelte';
  import StatusBar from './StatusBar.svelte';
  import PhotoViewer from './PhotoViewer.svelte';
  import AsciiBackdropCanvas from './AsciiBackdropCanvas.svelte';
  import { loadProgress } from '../stores/appState';
</script>

<div class="shell">
  <header class="title-bar">
    <span class="title-dots">● ● ●</span>
    <span class="title-text">\\xmas.251226</span>
  </header>

  <main class="viewport-area">
    <AsciiBackdropCanvas />
    <TreeCanvas />
    {#if !$loadProgress.ready}
      <div class="loading-overlay">
        <pre>tree...
[{$loadProgress.loaded}/{$loadProgress.total || '?'}]</pre>
      </div>
    {/if}
  </main>

  <StatusBar />
  <div class="scanlines"></div>
  <div class="crt-vignette"></div>
  <PhotoViewer />
</div>

<style>
  .shell {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: radial-gradient(ellipse 130% 90% at 50% 15%, var(--bg-glow) 0%, var(--bg) 55%, #020302 100%);
  }
  .title-bar {
    display: flex;
    align-items: center;
    gap: 1em;
    padding: 0.5em 1em;
    border-bottom: 1px solid var(--border);
    font-size: 0.75rem;
    color: var(--text-dim);
    z-index: 20;
    background: var(--bg-panel);
  }
  .title-dots {
    color: var(--border);
    letter-spacing: 0.2em;
  }
  .title-text {
    color: var(--text);
  }
  .viewport-area {
    position: relative;
    flex: 1;
    overflow: hidden;
  }
  .loading-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-dim);
    font-size: 0.85rem;
    pointer-events: none;
    background: radial-gradient(circle at center, rgba(0, 0, 0, 0.1), rgba(0, 0, 0, 0.5));
  }
  pre {
    text-align: center;
  }
</style>
