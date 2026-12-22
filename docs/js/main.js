import { App } from './app.js';

new App().start().catch((error) => {
  console.error(error);
  document.getElementById('view').textContent = "L'app n'a pas pu démarrer. Vérifie que le navigateur n'est pas en navigation privée, puis recharge la page.";
});
