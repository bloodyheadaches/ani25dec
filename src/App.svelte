<script lang="ts">
  import BootSequence from './lib/components/BootSequence.svelte';
  import TerminalShell from './lib/components/TerminalShell.svelte';
  import { bootComplete } from './lib/stores/appState';
</script>

{#if !$bootComplete}
  <BootSequence ondone={() => bootComplete.set(true)} />
{:else}
  <TerminalShell />
{/if}
