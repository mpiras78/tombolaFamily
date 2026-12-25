// Configurazione del progetto Firebase da usare per la sincronizzazione multi-giocatore.
//
// ISTRUZIONI (vedi anche README.md):
// 1. Vai su https://console.firebase.google.com, crea un progetto gratuito (piano Spark).
// 2. Attiva "Realtime Database" (modalità test o con le regole di firebase-database-rules.json).
// 3. In "Project settings" > "Your apps" aggiungi una Web app e copia qui sotto i valori
//    mostrati (apiKey, authDomain, databaseURL, projectId, ecc.).
//
// Questi valori sono pubblici per design (la sicurezza è demandata alle regole del
// database, non alla segretezza di questa configurazione): va comunque bene committarli
// in un repository pubblico per un progetto hobby come questo.
export const firebaseConfig = {
  apiKey: 'AIzaSyBtrHbz8m6gXguwYGM0ZouzK6OVtABnI8M',
  authDomain: 'tombolafamily.firebaseapp.com',
  databaseURL: 'https://tombolafamily-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'tombolafamily',
  storageBucket: 'tombolafamily.appspot.com',
  messagingSenderId: '946512032170',
  appId: '1:946512032170:web:168923890e7517b3e3bd3',
};
