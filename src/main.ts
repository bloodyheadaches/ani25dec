import './app.css';
import { mount } from 'svelte';
import App from './App.svelte';

const target = document.getElementById('app');
if (!target) {
  throw new Error('Missing #app root element');
}

// This is meant to feel like a small desktop app, not a web page: no
// right-click "save image as" / "inspect", no dragging images out, no
// accidental text-selection while panning the tree. Keyboard shortcuts and
// normal scrolling/zooming gestures are untouched.
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('dragstart', (e) => e.preventDefault());

// Svelte 5: components are mounted with mount(), not `new App()`.
const app = mount(App, { target });

export default app;
