<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { AsciiBackdrop } from '../engine/AsciiBackdrop';

  let canvas: HTMLCanvasElement | undefined = $state();
  let backdrop: AsciiBackdrop | null = null;

  onMount(() => {
    backdrop = new AsciiBackdrop(canvas!);
  });

  onDestroy(() => {
    backdrop?.destroy();
  });
</script>

<canvas class="ascii-backdrop" bind:this={canvas} aria-hidden="true"></canvas>

<style>
  .ascii-backdrop {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    display: block;
  }
</style>
