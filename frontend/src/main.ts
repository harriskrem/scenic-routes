import { createApp, createSSRApp } from 'vue';
import App from './App.vue';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../style.css';
import '../themes.css';

const root = document.getElementById('app');
if (!root) throw new Error('The app container is missing.');
// Development mounts normally; built HTML is hydrated without replacing its content.
const app = root.querySelector('main') ? createSSRApp(App) : createApp(App);
app.mount(root);
