<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { TreeEngine } from '../engine/TreeEngine';
  import { selectedPhoto, hoveredPhoto, loadProgress, photoCount } from '../stores/appState';
  import type { PhotoManifest } from '../engine/types';

  let host: HTMLDivElement | undefined = $state();
  let engine: TreeEngine | null = $state.raw(null);

  $effect(() => {
    engine?.setSuspended($selectedPhoto !== null);
  });

  onMount(async () => {
    const manifestModule = await import('../../generated/photo-manifest.json');
    const manifest = manifestModule.default as PhotoManifest;
    photoCount.set(manifest.count);
    loadProgress.set({ loaded: 0, total: manifest.count, ready: false });

    engine = await TreeEngine.mount(host!, {
      onSelect: (photo) => selectedPhoto.set(photo),
      onHover: (photo) => hoveredPhoto.set(photo),
      onProgress: (loaded, total) => loadProgress.update((p) => ({ ...p, loaded, total })),
      onReady: () => loadProgress.update((p) => ({ ...p, ready: true }))
    });

    await engine.build(manifest);
  });

  onDestroy(() => {
    engine?.destroy();
  });
</script>

<div class="tree-host" bind:this={host} aria-label="Árbol de Navidad interactivo construido con fotos"></div>

<style>
  .tree-host {
    position: absolute;
    inset: 0;
    z-index: 1;
  }
  .tree-host :global(canvas) {
    display: block;
    width: 100%;
    height: 100%;
  }
</style>
