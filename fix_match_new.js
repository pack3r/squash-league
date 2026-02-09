const fs = require('fs');
let t = fs.readFileSync('views/match-new.ejs', 'utf8');

// Fix JavaScript - change visibility for points matches
t = t.replace(
  /if \(typeRanking\.checked \|\| typePoints\.checked\) \{/,
  `// Points matches show max_players like friendly, but without ranking section
    if (typePoints.checked) {
      rankingSection.classList.remove('visible');
      maxPlayersGroup.style.display = 'block';
    } else if (typeRanking.checked) {`
);

// Fix event listener for typePoints
t = t.replace(
  /typeFriendly\.addEventListener\('change', updateFormVisibility\);/,
  `typeFriendly.addEventListener('change', updateFormVisibility);
    typePoints.addEventListener('change', updateFormVisibility);`
);

fs.writeFileSync('views/match-new.ejs', t);
console.log('Form visibility fixed for points matches');
