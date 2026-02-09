// Skrypt do naprawy match-detail.ejs - dodanie obsługi "Na punkty" dla przycisków potwierdzania
const fs = require('fs');

const filePath = 'views/match-detail.ejs';
let content = fs.readFileSync(filePath, 'utf8');

// Znajdź i zamień linię z warunkiem - dokładnie jak w pliku
const searchPattern = '          <% if (!match.is_ranking && isPlayer1) { %>';
const replacePattern = '          <% if ((!match.is_ranking || match.match_type_id === 4) && isPlayer1) { %>';

if (content.includes(searchPattern)) {
  content = content.replace(searchPattern, replacePattern);
  fs.writeFileSync(filePath, content);
  console.log('Naprawiono! Dodano warunek dla "Na punkty" w match-detail.ejs');
} else {
  console.log('Nie znaleziono linii. Szukam innych wariantów...');
  
  // Spróbuj innych wariantów
  const variants = [
    '           <% if (!match.is_ranking && isPlayer1) { %>',
    '          <% if (!match.is_ranking && isPlayer1) { %>',
    '<% if (!match.is_ranking && isPlayer1) { %>'
  ];
  
  for (const variant of variants) {
    if (content.includes(variant)) {
      console.log('Znaleziono wariant: "' + variant + '"');
      content = content.replace(variant, replacePattern);
      fs.writeFileSync(filePath, content);
      console.log('Naprawiono!');
      break;
    }
  }
}
