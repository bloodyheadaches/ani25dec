
<script lang="ts">
  import { onMount } from 'svelte';

  interface Props {
    lines?: string[];
    ondone?: () => void;
  }

  let {
    lines = [
      '...    ...     ...     ...',
      'ASSETS.VAULT ..... OK',
      'descomprimiendo recuerdos ........ OK',
      'reconstruyendo árbolito ........ OK',
      '',
      'feliz navidad ^^',
      ''
    ],
    ondone
  }: Props = $props();

  let visibleLines: string[] = $state([]);
  let currentText = $state('');
  let skipped = false;
  let finished = false;

  const CHAR_DELAY = 75;
  const LINE_DELAY = 1000;
  const FINISH_DELAY = 1000;

  let timers: ReturnType<typeof setTimeout>[] = [];

  function wait(callback: () => void, delay: number) {
    const timer = setTimeout(callback, delay);
    timers.push(timer);
  }

  function finish() {
    if (finished) return;
    finished = true;
    ondone?.();
  }

  function typeLine(lineIndex: number) {
    if (skipped) return;

    if (lineIndex >= lines.length) {
      wait(finish, FINISH_DELAY);
      return;
    }

    const line = lines[lineIndex];
    let charIndex = 0;

    function typeCharacter() {
      if (skipped) return;

      if (charIndex >= line.length) {
        visibleLines = [...visibleLines, line];
        currentText = '';

        wait(() => typeLine(lineIndex + 1), LINE_DELAY);
        return;
      }

      const char = line[charIndex];
      currentText += char;
      charIndex++;

      // Natural pauses after punctuation.
      let delay = CHAR_DELAY;

      if ('.!,?'.includes(char)) delay += 180;
      if (char === ' ') delay += 15;

      wait(typeCharacter, delay);
    }

    typeCharacter();
  }

  onMount(() => {
    typeLine(0);

    return () => {
      timers.forEach(clearTimeout);
    };
  });

  function skip() {
    if (skipped || finished) return;

    skipped = true;
    timers.forEach(clearTimeout);
    timers = [];

    visibleLines = [...lines];
    currentText = '';

    finish();
  }
</script>

<div class="boot" onclick={skip} onkeydown={skip} role="button" tabindex="0">
  <pre>{[...visibleLines, currentText].join('\n')}<span class="cursor">_</span></pre>
  <div class="hint">[ bpmh@bpmh > ./Anita.sh]</div>
</div>

<style>
  .boot {
    position: fixed;
    inset: 0;
    background: var(--bg);
    color: var(--accent);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    z-index: 100;
  }

  pre {
    font-family: var(--font-mono);
    font-size: clamp(0.85rem, 2vw, 1.15rem);
    line-height: 1.6;
    white-space: pre-wrap;
    text-align: left;
  }

  .cursor {
    animation: blink 1s steps(1) infinite;
  }

  .hint {
    margin-top: 2rem;
    color: var(--text-dim);
    font-size: 0.75rem;
    letter-spacing: 0.15em;
  }

  @keyframes blink {
    50% {
      opacity: 0;
    }
  }
</style>
