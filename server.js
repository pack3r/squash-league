const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const path = require('path');
const { initDatabase, getDb, saveDatabase } = require('./database');

const app = express();
const PORT = process.env.PORT || 3002;

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(session({
  secret: 'gsl-secret-key-change-in-production',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 }
}));

// Auth middleware
const requireAuth = (req, res, next) => {
  if (!req.session.userId) {
    return res.redirect('/login');
  }
  next();
};

const requireAdmin = (req, res, next) => {
  if (!req.session.userId || !req.session.isAdmin) {
    return res.status(403).send('Access denied');
  }
  next();
};

// Helpers
const db = () => getDb();

const getCurrentSeason = () => db().prepare('SELECT * FROM seasons WHERE is_active = 1').get();
const getUser = (id) => db().prepare('SELECT * FROM users WHERE id = ?').get(id);

const renderWithLayout = (res, template, data = {}) => {
  const season = getCurrentSeason();
  const user = res.locals.user || (req => {
    const sess = req.session;
    return sess?.userId ? getUser(sess.userId) : null;
  })(res.req);
  res.render(template, { ...data, season, user });
};

// ==================== PUBLIC ROUTES ====================

app.get('/', (req, res) => {
  // Redirect logged-in users to dashboard
  if (req.session.userId) {
    return res.redirect('/dashboard');
  }
  
  const season = getCurrentSeason();
  const players = season ? db().prepare(`
    SELECT u.id, u.name, u.surname, u.nickname,
           COUNT(DISTINCT m.id) as matches_played,
           SUM(CASE WHEN m.status = 'completed' AND 
                    ((m.player1_id = u.id AND COALESCE(mr.player1_sets, 0) > COALESCE(mr.player2_sets, 0)) OR 
                     (m.player2_id = u.id AND COALESCE(mr.player2_sets, 0) > COALESCE(mr.player1_sets, 0))) 
                    THEN 1 ELSE 0 END) as wins,
           SUM(CASE WHEN m.status = 'completed' AND 
                    ((m.player1_id = u.id AND COALESCE(mr.player1_sets, 0) < COALESCE(mr.player2_sets, 0)) OR 
                     (m.player2_id = u.id AND COALESCE(mr.player2_sets, 0) < COALESCE(mr.player1_sets, 0))) 
                    THEN 1 ELSE 0 END) as losses,
           SUM(CASE WHEN m.status = 'completed' AND m.player1_id = u.id THEN COALESCE(mr.player1_sets, 0) 
                    WHEN m.status = 'completed' AND m.player2_id = u.id THEN COALESCE(mr.player2_sets, 0) ELSE 0 END) as sets_won,
           SUM(CASE WHEN m.status = 'completed' AND m.player1_id = u.id THEN COALESCE(mr.player2_sets, 0) 
                    WHEN m.status = 'completed' AND m.player2_id = u.id THEN COALESCE(mr.player1_sets, 0) ELSE 0 END) as sets_lost
    FROM users u
    LEFT JOIN matches m ON (m.player1_id = u.id OR m.player2_id = u.id) 
                        AND m.season_id = ? 
                        AND m.status = 'completed' 
                        AND m.is_ranking = 1
    LEFT JOIN match_results mr ON mr.match_id = m.id
    WHERE u.season_id = ?
    GROUP BY u.id
    ORDER BY wins DESC, (sets_won - sets_lost) DESC, matches_played DESC
  `).all(season.id, season.id) : [];
  
  const upcomingMatches = season ? db().prepare(`
    SELECT m.*, u1.nickname as player1_nickname, u1.name as player1_name, u1.surname as player1_surname,
           u2.nickname as player2_nickname, u2.name as player2_name, u2.surname as player2_surname
    FROM matches m
    JOIN users u1 ON m.player1_id = u1.id
    LEFT JOIN users u2 ON m.player2_id = u2.id
    WHERE m.season_id = ? AND m.status IN ('open', 'pending', 'confirmed') AND m.is_ranking = 1
    ORDER BY m.proposed_datetime ASC
  `).all(season.id) : [];

  const currentUser = req.session.userId ? getUser(req.session.userId) : null;
  const notifications = currentUser ? db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(currentUser.id) : [];

  res.render('index', { 
    season, 
    players, 
    upcomingMatches,
    notifications,
    user: currentUser,
    page: 'home'
  });
});

// ==================== AUTH ROUTES ====================

app.get('/register', (req, res) => {
  res.render('register', { season: getCurrentSeason(), user: null, page: 'register' });
});

app.post('/register', (req, res) => {
  const { name, surname, email, password, nickname, phone } = req.body;
  
  // Check if email already exists
  const existing = db().prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (existing) {
    return res.render('register', { 
      season: getCurrentSeason(), 
      user: null, 
      error: 'Ten email jest już zarejestrowany',
      page: 'register'
    });
  }
  
  try {
    const hashedPassword = bcrypt.hashSync(password, 10);
    
    db().prepare('INSERT INTO users (name, surname, email, password, nickname, phone, season_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(name, surname, email, hashedPassword, nickname || null, phone || null, null);
    
    // Get the new user ID
    const newUser = db().prepare('SELECT id FROM users WHERE email = ?').get(email);
    
    // Add welcome notification
    db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
      newUser.id,
      'info',
      'Witamy w GSL!',
      'Tutaj będziesz otrzymywać powiadomienia o meczach, wynikach i ważnych wydarzeniach. Regularnie sprawdzaj zakładkę powiadomienia!',
      '/notifications'
    );
    
    res.redirect('/login');
  } catch (err) {
    console.error('Registration error:', err);
    res.render('register', { 
      season: getCurrentSeason(), 
      user: null, 
      error: 'Wystąpił błąd podczas rejestracji. Spróbuj ponownie.',
      page: 'register'
    });
  }
});

app.get('/login', (req, res) => {
  res.render('login', { season: getCurrentSeason(), user: null, error: null, page: 'login' });
});

app.post('/login', (req, res) => {
  const { email, password } = req.body;
  const user = db().prepare('SELECT * FROM users WHERE email = ?').get(email);
  
  if (user && bcrypt.compareSync(password, user.password)) {
    req.session.userId = user.id;
    req.session.isAdmin = user.is_admin;
    return res.redirect('/dashboard');
  }
  
  res.render('login', { season: getCurrentSeason(), user: null, error: 'Invalid credentials', page: 'login' });
});

app.get('/logout', (req, res) => {
  req.session.destroy();
  res.redirect('/');
});

// ==================== DASHBOARD ====================

app.get('/dashboard', requireAuth, (req, res) => {
  const user = getUser(req.session.userId);
  const season = getCurrentSeason();
  
  const myMatches = db().prepare(`
    SELECT m.*, 
           u1.nickname as player1_nickname, u1.name as p1_name, u1.surname as p1_surname,
           u2.nickname as player2_nickname, u2.name as p2_name, u2.surname as p2_surname,
           mr.player1_sets, mr.player2_sets
    FROM matches m
    JOIN users u1 ON m.player1_id = u1.id
    LEFT JOIN users u2 ON m.player2_id = u2.id
    LEFT JOIN match_results mr ON mr.match_id = m.id
    WHERE (m.player1_id = ? OR m.player2_id = ?) AND m.status != 'completed'
    ORDER BY m.created_at DESC
  `).all(user.id, user.id);
  
  const openMatches = db().prepare(`
    SELECT m.*, u1.nickname as player1_nickname, u1.name as player1_name, u1.surname as player1_surname
    FROM matches m
    JOIN users u1 ON m.player1_id = u1.id
    WHERE m.status = 'open' AND m.player1_id != ? AND m.is_ranking = 1
    ORDER BY m.proposed_datetime ASC
  `).all(user.id);

  // Get all active leagues with user membership status
  const leagues = db().prepare(`
    SELECT l.*, 
           CASE WHEN m.id IS NOT NULL THEN 'member' 
                WHEN jr.id IS NOT NULL THEN 'requested' 
                ELSE 'none' END as user_status
    FROM leagues l
    LEFT JOIN memberships m ON m.league_id = l.id AND m.user_id = ? AND m.status = 'active' AND m.season_id IS NULL
    LEFT JOIN join_requests jr ON jr.league_id = l.id AND jr.user_id = ? AND jr.status = 'pending' AND jr.season_id IS NULL
    WHERE l.is_active = 1
    ORDER BY l.name
  `).all(user.id, user.id);
  
  // For each league, get its active seasons and user membership status
  const leaguesWithSeasons = leagues.map(league => {
    const seasons = db().prepare(`
      SELECT s.*, 
             CASE WHEN jr.id IS NOT NULL THEN 'requested' 
                  WHEN m.id IS NOT NULL THEN 'member' 
                  ELSE 'none' END as user_status
      FROM seasons s
      LEFT JOIN join_requests jr ON jr.season_id = s.id AND jr.user_id = ? AND jr.status = 'pending'
      LEFT JOIN memberships m ON m.season_id = s.id AND m.user_id = ? AND m.status = 'active'
      WHERE s.league_id = ? AND s.is_active = 1
      ORDER BY s.created_at DESC
    `).all(user.id, user.id, league.id);
    return { ...league, seasons };
  });

  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(user.id);
  
  // Get active announcement for current user (created in last 24h and not dismissed)
  const activeAnnouncement = db().prepare(`
    SELECT a.* FROM announcements a
    WHERE a.is_active = 1
    AND a.created_at > datetime('now', '-24 hours')
    AND NOT EXISTS (
      SELECT 1 FROM user_dismissed_announcements d 
      WHERE d.announcement_id = a.id AND d.user_id = ?
    )
    ORDER BY a.created_at DESC
    LIMIT 1
  `).get(user.id);
  
  res.render('dashboard', { user, season, myMatches, openMatches, notifications, activeAnnouncement, page: 'dashboard' });
});

// Dismiss announcement
app.post('/announcements/:id/dismiss', requireAuth, (req, res) => {
  const user = getUser(req.session.userId);
  const announcementId = parseInt(req.params.id);
  
  db().prepare('INSERT OR IGNORE INTO user_dismissed_announcements (announcement_id, user_id) VALUES (?, ?)').run(announcementId, user.id);
  
  res.json({ success: true });
});

app.get('/leagues', requireAuth, (req, res) => {
  const user = getUser(req.session.userId);
  const season = getCurrentSeason();

  // Get all active leagues with user membership status
  const leagues = db().prepare(`
    SELECT l.*, 
           CASE WHEN m.id IS NOT NULL THEN 'member' 
                WHEN jr.id IS NOT NULL THEN 'requested' 
                ELSE 'none' END as user_status
    FROM leagues l
    LEFT JOIN memberships m ON m.league_id = l.id AND m.user_id = ? AND m.status = 'active' AND m.season_id IS NULL
    LEFT JOIN join_requests jr ON jr.league_id = l.id AND jr.user_id = ? AND jr.status = 'pending' AND jr.season_id IS NULL
    WHERE l.is_active = 1
    ORDER BY l.name
  `).all(user.id, user.id);
  
  // For each league, get its active seasons and user membership status
  const leaguesWithSeasons = leagues.map(league => {
    const seasons = db().prepare(`
      SELECT s.*, 
             CASE WHEN jr.id IS NOT NULL THEN 'requested' 
                  WHEN m.id IS NOT NULL THEN 'member' 
                  ELSE 'none' END as user_status
      FROM seasons s
      LEFT JOIN join_requests jr ON jr.season_id = s.id AND jr.user_id = ? AND jr.status = 'pending'
      LEFT JOIN memberships m ON m.season_id = s.id AND m.user_id = ? AND m.status = 'active'
      WHERE s.league_id = ? AND s.is_active = 1
      ORDER BY s.created_at DESC
    `).all(user.id, user.id, league.id);
    return { ...league, seasons };
  });

  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(user.id);
  
  res.render('leagues', { user, season, leaguesList: leaguesWithSeasons, notifications, page: 'leagues' });
});

app.get('/open-matches', requireAuth, (req, res) => {
  const user = getUser(req.session.userId);
  const season = getCurrentSeason();
  
  const openMatches = db().prepare(`
    SELECT m.*, u1.nickname as player1_nickname, u1.name as player1_name, u1.surname as player1_surname
    FROM matches m
    JOIN users u1 ON m.player1_id = u1.id
    WHERE m.status = 'open' AND m.player1_id != ? AND m.is_ranking = 1
    ORDER BY m.proposed_datetime ASC
  `).all(user.id);

  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(user.id);
  
  res.render('open-matches', { user, season, openMatches, notifications, page: 'open-matches' });
});

app.get('/free-matches', requireAuth, (req, res) => {
  const user = getUser(req.session.userId);
  const season = getCurrentSeason();
  
  const freeMatches = db().prepare(`
    SELECT m.*, u1.nickname as player1_nickname, u1.name as player1_name, u1.surname as player1_surname,
           u2.nickname as player2_nickname, u2.name as player2_name, u2.surname as player2_surname
    FROM matches m
    JOIN users u1 ON m.player1_id = u1.id
    LEFT JOIN users u2 ON m.player2_id = u2.id
    WHERE m.is_ranking = 0 AND m.status IN ('open', 'pending', 'confirmed')
    ORDER BY m.proposed_datetime ASC
  `).all();

  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(user.id);
  
  res.render('free-matches', { user, season, freeMatches, notifications, page: 'free-matches' });
});

// Moje mecze towarzyskie
app.get('/my-friendly-matches', requireAuth, (req, res) => {
  const user = getUser(req.session.userId);
  const season = getCurrentSeason();
  
  const myFriendlyMatches = db().prepare(`
    SELECT m.*,
           u1.nickname as player1_nickname, u1.name as player1_name, u1.surname as player1_surname,
           u2.nickname as player2_nickname, u2.name as player2_name, u2.surname as player2_surname,
           mr.player1_sets, mr.player2_sets
    FROM matches m
    JOIN users u1 ON m.player1_id = u1.id
    LEFT JOIN users u2 ON m.player2_id = u2.id
    LEFT JOIN match_results mr ON mr.match_id = m.id
    WHERE m.is_ranking = 0 AND (m.player1_id = ? OR m.player2_id = ?)
    ORDER BY m.proposed_datetime DESC
  `).all(user.id, user.id);

  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(user.id);
  
  res.render('my-friendly-matches', { user, season, myFriendlyMatches, notifications, page: 'my-friendly-matches' });
});

app.get('/my-results', requireAuth, (req, res) => {
  const user = getUser(req.session.userId);
  const season = getCurrentSeason();
  
  const completedMatches = db().prepare(`
    SELECT m.*, 
           u1.nickname as player1_nickname, u1.name as p1_name, u1.surname as p1_surname,
           u2.nickname as player2_nickname, u2.name as p2_name, u2.surname as p2_surname,
           mr.player1_sets, mr.player2_sets
    FROM matches m
    JOIN users u1 ON m.player1_id = u1.id
    LEFT JOIN users u2 ON m.player2_id = u2.id
    LEFT JOIN match_results mr ON mr.match_id = m.id
    WHERE m.status = 'completed' AND (m.player1_id = ? OR m.player2_id = ?)
    ORDER BY m.created_at DESC
  `).all(user.id, user.id);

  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(user.id);
  
  res.render('my-results', { user, season, completedMatches, notifications, page: 'my-results' });
});

// Team page - public route
app.get('/team', (req, res) => {
  const user = req.session.userId ? getUser(req.session.userId) : null;
  const season = getCurrentSeason();
  res.render('team', { user, season, page: 'team' });
});

// ==================== MATCHES ====================

app.get('/matches/new', requireAuth, (req, res) => {
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);
  res.render('match-new', { 
    season: getCurrentSeason(), 
    notifications,
    user: getUser(req.session.userId),
    error: null,
    page: 'new-match'
  });
});

app.post('/matches/new', requireAuth, (req, res) => {
  const { match_date, match_hour, duration_hours, max_players, sets_to_win, points_per_set, is_ranking, match_type } = req.body;
  const season = getCurrentSeason();
  const user = getUser(req.session.userId);
  
  // Build datetime from date and hour (no minutes)
  const proposed_datetime = match_type === 'friendly'
    ? `${match_date}T${match_hour}:00:00`
    : `${match_date}T${match_hour}:00:00`;
  
  // Allow friendly matches without a season
  const isRanking = is_ranking ? 1 : 0;
  const isPoints = match_type === 'points';
  const isFriendly = match_type === 'friendly' ? 1 : 0;
  
  // Points matches don't require a season
  if ((isRanking || isPoints) && !season) {
    return res.render('match-new', {
      season: getCurrentSeason(),
      user,
      error: 'Brak aktywnego sezonu. Tylko mecze towarzyskie moga byc tworzone bez sezonu.',
      page: 'new-match'
    });
  }
  
  try {
    const seasonId = (isRanking || isPoints) && season ? season.id : null;
    const leagueId = (isRanking || isPoints) && season ? season.league_id : null;
    const duration = duration_hours ? parseInt(duration_hours) : 1;
    const maxP = max_players ? parseInt(max_players) : 2;
    
    db().prepare(`
      INSERT INTO matches (
        match_type_id, season_id, league_id, player1_id, proposed_datetime,
        sets_to_win, points_per_set, is_ranking, duration_hours, max_players
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(isPoints ? 4 : (isRanking ? 3 : 1), seasonId, leagueId, user.id, proposed_datetime, sets_to_win || 2, points_per_set || 11, isRanking || isPoints ? 1 : 0, duration, maxP);
    
    res.redirect('/dashboard');
  } catch (err) {
    console.error('Match creation error:', err);
    res.render('match-new', {
      season: getCurrentSeason(),
      user,
      error: 'Error creating match',
      page: 'new-match'
    });
  }
});

app.get('/matches/:id', requireAuth, (req, res) => {
  const match = db().prepare(`
    SELECT m.*,
           u1.nickname as p1_nickname, u1.name as p1_name, u1.surname as p1_surname, u1.id as p1_id,
           u2.nickname as p2_nickname, u2.name as p2_name, u2.surname as p2_surname, u2.id as p2_id,
           u3.nickname as p3_nickname, u3.name as p3_name, u3.surname as p3_surname, u3.id as p3_id,
           u4.nickname as p4_nickname, u4.name as p4_name, u4.surname as p4_surname, u4.id as p4_id
    FROM matches m
    JOIN users u1 ON m.player1_id = u1.id
    LEFT JOIN users u2 ON m.player2_id = u2.id
    LEFT JOIN users u3 ON m.player3_id = u3.id
    LEFT JOIN users u4 ON m.player4_id = u4.id
    WHERE m.id = ?
  `).get(req.params.id);
  
  if (!match) return res.status(404).send('Match not found');
  
  const messages = db().prepare(`
    SELECT m.*, u.nickname as sender_nickname, u.name as sender_name, u.surname as sender_surname
    FROM messages m
    JOIN users u ON m.user_id = u.id
    WHERE m.match_id = ?
    ORDER BY m.created_at ASC
  `).all(match.id);
  
  const result = db().prepare('SELECT * FROM match_results WHERE match_id = ?').get(match.id);
  const sets = db().prepare('SELECT * FROM match_sets WHERE match_id = ? ORDER BY set_number').all(match.id);
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);
  
  // Get error from session and clear it
  const error = req.session.error;
  delete req.session.error;
  
  res.render('match-detail', {
    match,
    messages,
    result,
    sets,
    notifications,
    error,
    user: getUser(req.session.userId),
    season: getCurrentSeason(),
    page: 'match'
  });
});

// Calendar/Schedule page
app.get('/calendar', requireAuth, (req, res) => {
  // Get all matches for the current month (or specified month)
  const year = req.query.year || new Date().getFullYear();
  const month = req.query.month || new Date().getMonth() + 1;
  
  const matches = db().prepare(`
    SELECT m.*,
           u1.name as p1_name, u1.surname as p1_surname, u1.nickname as p1_nickname,
           u2.name as p2_name, u2.surname as p2_surname, u2.nickname as p2_nickname,
           l.name as league_name,
           s.name as season_name
    FROM matches m
    LEFT JOIN users u1 ON m.player1_id = u1.id
    LEFT JOIN users u2 ON m.player2_id = u2.id
    LEFT JOIN leagues l ON m.league_id = l.id
    LEFT JOIN seasons s ON m.season_id = s.id
    WHERE m.status IN ('open', 'confirmed', 'pending')
    AND (m.proposed_datetime IS NOT NULL OR m.confirmed_datetime IS NOT NULL)
    ORDER BY COALESCE(m.confirmed_datetime, m.proposed_datetime) ASC
  `).all();
  
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);
  const season = getCurrentSeason();
  
  // Get active announcement
  const user = getUser(req.session.userId);
  const activeAnnouncement = db().prepare(`
    SELECT a.* FROM announcements a
    WHERE a.is_active = 1
    AND a.created_at > datetime('now', '-24 hours')
    AND NOT EXISTS (
      SELECT 1 FROM user_dismissed_announcements d 
      WHERE d.announcement_id = a.id AND d.user_id = ?
    )
    ORDER BY a.created_at DESC
    LIMIT 1
  `).get(user.id);
  
  res.render('calendar', {
    matches,
    year: parseInt(year),
    month: parseInt(month),
    notifications,
    season,
    activeAnnouncement,
    user: getUser(req.session.userId),
    page: 'calendar'
  });
});

app.post('/matches/:id/join', requireAuth, (req, res) => {
  const match = db().prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
  if (!match || match.status !== 'open') return res.status(400).send('Cannot join this match');
  
  // Check if user is already in the match
  if (match.player1_id === req.session.userId || match.player2_id === req.session.userId ||
      match.player3_id === req.session.userId || match.player4_id === req.session.userId) {
    return res.status(400).send('You are already in this match');
  }
  
  const newPlayer = getUser(req.session.userId);
  const player1 = getUser(match.player1_id);
  
  // Find next available player slot
  let playerSlot = null;
  let playerField = null;
  if (!match.player2_id) {
    playerSlot = 2;
    playerField = 'player2_id';
  } else if (!match.player3_id && (match.max_players || 2) >= 3) {
    playerSlot = 3;
    playerField = 'player3_id';
  } else if (!match.player4_id && (match.max_players || 2) >= 4) {
    playerSlot = 4;
    playerField = 'player4_id';
  } else {
    return res.status(400).send('Match is full');
  }
  
  // Notify player1 that someone joined their open match
  db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
    match.player1_id,
    'join',
    'Ktoś dołączył do Twojego meczu',
    `Gracz ${newPlayer.nickname || newPlayer.name + ' ' + newPlayer.surname} dołączył do Twojego otwartego meczu. Zaakceptuj przeciwnika aby mógł uczestniczyć.`,
    `/matches/${match.id}`
  );
  
  // Update match with new player (status remains 'open' for friendly matches with multiple players)
  const newStatus = match.is_ranking ? 'pending' : 'open';
  db().prepare(`UPDATE matches SET ${playerField} = ?, status = ? WHERE id = ?`).run(req.session.userId, newStatus, match.id);
  res.redirect(`/matches/${match.id}`);
});

app.post('/matches/:id/confirm-opponent', requireAuth, (req, res) => {
  const match = db().prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
  if (!match || match.status !== 'pending') return res.status(400).send('Cannot confirm opponent');
  if (match.player1_id !== req.session.userId) return res.status(403).send('Only player1 can confirm');
  
  const player1 = getUser(match.player1_id);
  const player2 = getUser(match.player2_id);
  
  // Notify player2 that they are confirmed for the match
  db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
    match.player2_id,
    'confirmed',
    'Mecz potwierdzony',
    `Twój mecz przeciwko ${player1.nickname || player1.name + ' ' + player1.surname} został potwierdzony. Teraz możecie ustalić datę gry.`,
    `/matches/${match.id}`
  );
  
  db().prepare('UPDATE matches SET status = ?, confirmed_datetime = ? WHERE id = ?').run('confirmed', new Date().toISOString(), match.id);
  res.redirect(`/matches/${match.id}`);
});

app.post('/matches/:id/confirm-player/:playerNum', requireAuth, (req, res) => {
  const match = db().prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
  if (!match) return res.status(400).send('Match not found');
  if (match.player1_id !== req.session.userId) return res.status(403).send('Only organizer can confirm');
  
  const playerNum = parseInt(req.params.playerNum);
  const playerField = `player${playerNum}_confirmed`;
  const playerIdField = `player${playerNum}_id`;
  
  if (!match[playerIdField]) return res.status(400).send('Player not found');
  
  const player = getUser(match[playerIdField]);
  const organizer = getUser(match.player1_id);
  
  // Notify player that they are confirmed
  db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
    match[playerIdField],
    'confirmed',
    'Zaakceptowano do spotkania',
    `${organizer.nickname || organizer.name + ' ' + organizer.surname} zaakceptował Cię do spotkania towarzyskiego.`,
    `/matches/${match.id}`
  );
  
  db().prepare(`UPDATE matches SET ${playerField} = 1 WHERE id = ?`).run(match.id);
  res.redirect(`/matches/${match.id}`);
});

app.post('/matches/:id/reject-player/:playerNum', requireAuth, (req, res) => {
  const match = db().prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
  if (!match) return res.status(400).send('Match not found');
  if (match.player1_id !== req.session.userId) return res.status(403).send('Only organizer can reject');
  
  const playerNum = parseInt(req.params.playerNum);
  const playerIdField = `player${playerNum}_id`;
  const playerConfirmedField = `player${playerNum}_confirmed`;
  
  if (!match[playerIdField]) return res.status(400).send('Player not found');
  
  const player = getUser(match[playerIdField]);
  const organizer = getUser(match.player1_id);
  
  // Notify player that they were rejected
  db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
    match[playerIdField],
    'rejected',
    'Odrzucono z spotkania',
    `${organizer.nickname || organizer.name + ' ' + organizer.surname} odrzucił Twoją prośbę o dołączenie do spotkania towarzyskiego.`,
    `/dashboard`
  );
  
  // Remove player from match
  db().prepare(`UPDATE matches SET ${playerIdField} = NULL, ${playerConfirmedField} = 0 WHERE id = ?`).run(match.id);
  res.redirect(`/matches/${match.id}`);
});

app.post('/matches/:id/withdraw', requireAuth, (req, res) => {
  const match = db().prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
  if (!match || match.status !== 'pending') return res.status(400).send('Cannot withdraw');
  if (match.player2_id !== req.session.userId) return res.status(403).send('Only player2 can withdraw');
  
  // Reset match to open status
  db().prepare('UPDATE matches SET player2_id = NULL, status = ? WHERE id = ?').run('open', match.id);
  res.redirect('/dashboard');
});

app.post('/matches/:id/reject-opponent', requireAuth, (req, res) => {
  const match = db().prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
  if (!match || match.status !== 'pending') return res.status(400).send('Cannot reject opponent');
  if (match.player1_id !== req.session.userId) return res.status(403).send('Only player1 can reject');
  
  const { reason } = req.body;
  if (!reason || reason.trim() === '') return res.status(400).send('Reason is required');
  
  const p2 = getUser(match.player2_id);
  const p1 = getUser(match.player1_id);
  
  // Create notification for player2
  db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
    match.player2_id,
    'rejection',
    'Zostałeś odrzucony z meczu',
    `Gracz ${p1.nickname || p1.name + ' ' + p1.surname} odrzucił Twoją propozycję gry. Powód: ${reason}`,
    `/matches/${match.id}`
  );
  
  // Reset match to open status
  db().prepare('UPDATE matches SET player2_id = NULL, status = ? WHERE id = ?').run('open', match.id);
  
  res.redirect(`/matches/${match.id}`);
});

// Notifications
app.get('/notifications', requireAuth, (req, res) => {
  const notifications = db().prepare(`
    SELECT * FROM notifications 
    WHERE user_id = ? 
    ORDER BY created_at DESC
  `).all(req.session.userId);
  
  res.render('notifications', {
    notifications,
    user: getUser(req.session.userId),
    season: getCurrentSeason(),
    page: 'notifications'
  });
});

app.post('/notifications/:id/read', requireAuth, (req, res) => {
  const notification = db().prepare('SELECT * FROM notifications WHERE id = ? AND user_id = ?').get(req.params.id, req.session.userId);
  if (!notification) return res.status(404).send('Notification not found');
  
  db().prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(req.params.id);
  
  if (notification.link) {
    res.redirect(notification.link);
  } else {
    res.redirect('/dashboard?tab=notifications');
  }
});

app.post('/notifications/read-all', requireAuth, (req, res) => {
  db().prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.session.userId);
  res.redirect('/dashboard?tab=notifications');
});

app.post('/matches/:id/confirm', requireAuth, (req, res) => {
  const match = db().prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
  if (!match || match.status !== 'pending') return res.status(400).send('Cannot confirm');
  
  const user = getUser(req.session.userId);
  if (match.player1_id === user.id) {
    db().prepare('UPDATE matches SET player1_confirmed = 1 WHERE id = ?').run(match.id);
  } else if (match.player2_id === user.id) {
    db().prepare('UPDATE matches SET player2_confirmed = 1 WHERE id = ?').run(match.id);
  }
  
  const updated = db().prepare('SELECT * FROM matches WHERE id = ?').get(match.id);
  if (updated.player1_confirmed && updated.player2_confirmed) {
    db().prepare('UPDATE matches SET status = ?, confirmed_datetime = ? WHERE id = ?').run('confirmed', new Date().toISOString(), match.id);
  }
  
  res.redirect(`/matches/${match.id}`);
});

app.post('/matches/:id/confirm-result', requireAuth, (req, res) => {
  const match = db().prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
  if (!match || match.status !== 'confirmed') return res.status(400).send('Match not ready');
  
  const result = db().prepare('SELECT * FROM match_results WHERE match_id = ?').get(match.id);
  if (!result) return res.status(400).send('No result to confirm');
  
  const user = getUser(req.session.userId);
  let justConfirmed = false;
  
  if (match.player1_id === user.id && !result.player1_confirmed) {
    db().prepare('UPDATE match_results SET player1_confirmed = 1 WHERE id = ?').run(result.id);
    justConfirmed = true;
  } else if (match.player2_id === user.id && !result.player2_confirmed) {
    db().prepare('UPDATE match_results SET player2_confirmed = 1 WHERE id = ?').run(result.id);
    justConfirmed = true;
  }
  
  // Notify the player who submitted the result that opponent confirmed
  if (justConfirmed) {
    const opponentId = match.player1_id === user.id ? match.player2_id : match.player1_id;
    const opponent = getUser(opponentId);
    db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
      opponentId,
      'result_confirmed',
      'Twój wynik został potwierdzony',
      `${user.nickname || user.name + ' ' + user.surname} potwierdził wynik meczu ${result.player1_sets}:${result.player2_sets}.`,
      `/matches/${match.id}`
    );
  }
  
  // Check if both confirmed
  const updated = db().prepare('SELECT * FROM match_results WHERE id = ?').get(result.id);
  if (updated.player1_confirmed && updated.player2_confirmed) {
    db().prepare('UPDATE matches SET status = ? WHERE id = ?').run('completed', match.id);
    
    // Notify both players that the match is completed
    const player1 = getUser(match.player1_id);
    const player2 = getUser(match.player2_id);
    
    db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
      match.player1_id,
      'match_completed',
      'Mecz zakończony',
      `Twój mecz przeciwko ${player2.nickname || player2.name + ' ' + player2.surname} został zakończony. Wynik: ${result.player1_sets}:${result.player2_sets}.`,
      `/matches/${match.id}`
    );
    db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
      match.player2_id,
      'match_completed',
      'Mecz zakończony',
      `Twój mecz przeciwko ${player1.nickname || player1.name + ' ' + player1.surname} został zakończony. Wynik: ${result.player1_sets}:${result.player2_sets}.`,
      `/matches/${match.id}`
    );
  }
  
  res.redirect(`/matches/${match.id}`);
});

app.get('/matches/:id/confirm-result', requireAuth, (req, res) => {
  const match = db().prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
  if (!match || match.status !== 'confirmed') return res.status(400).send('Match not ready');
  
  const result = db().prepare('SELECT * FROM match_results WHERE match_id = ?').get(match.id);
  if (!result) return res.status(400).send('No result to confirm');
  
  const user = getUser(req.session.userId);
  let justConfirmed = false;
  
  if (match.player1_id === user.id && !result.player1_confirmed) {
    db().prepare('UPDATE match_results SET player1_confirmed = 1 WHERE id = ?').run(result.id);
    justConfirmed = true;
  } else if (match.player2_id === user.id && !result.player2_confirmed) {
    db().prepare('UPDATE match_results SET player2_confirmed = 1 WHERE id = ?').run(result.id);
    justConfirmed = true;
  }
  
  // Notify the player who submitted the result that opponent confirmed
  if (justConfirmed) {
    const opponentId = match.player1_id === user.id ? match.player2_id : match.player1_id;
    const opponent = getUser(opponentId);
    db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
      opponentId,
      'result_confirmed',
      'Twój wynik został potwierdzony',
      `${user.nickname || user.name + ' ' + user.surname} potwierdził wynik meczu ${result.player1_sets}:${result.player2_sets}.`,
      `/matches/${match.id}`
    );
  }
  
  // Check if both confirmed
  const updated = db().prepare('SELECT * FROM match_results WHERE id = ?').get(result.id);
  if (updated.player1_confirmed && updated.player2_confirmed) {
    db().prepare('UPDATE matches SET status = ? WHERE id = ?').run('completed', match.id);
    
    // Notify both players that the match is completed
    const player1 = getUser(match.player1_id);
    const player2 = getUser(match.player2_id);
    
    db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
      match.player1_id,
      'match_completed',
      'Mecz zakończony',
      `Twój mecz przeciwko ${player2.nickname || player2.name + ' ' + player2.surname} został zakończony. Wynik: ${result.player1_sets}:${result.player2_sets}.`,
      `/matches/${match.id}`
    );
    db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
      match.player2_id,
      'match_completed',
      'Mecz zakończony',
      `Twój mecz przeciwko ${player1.nickname || player1.name + ' ' + player1.surname} został zakończony. Wynik: ${result.player1_sets}:${result.player2_sets}.`,
      `/matches/${match.id}`
    );
  }
  
  res.redirect(`/matches/${match.id}`);
});

app.post('/matches/:id/message', requireAuth, (req, res) => {
  const { message } = req.body;
  if (!message) return res.status(400).send('Message content required');
  db().prepare('INSERT INTO messages (match_id, user_id, message) VALUES (?, ?, ?)').run(req.params.id, req.session.userId, message);
  res.redirect(`/matches/${req.params.id}`);
});


// Save pair result for "Na punkty" matches
app.post('/matches/:id/pair-result', requireAuth, (req, res) => {
  const match = db().prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
  if (!match || match.match_type_id !== 4) {
    return res.status(400).send('Invalid match type');
  }

  const { player_a_id, player_b_id, player_a_sets, player_b_sets } = req.body;

  // Check if user is one of the players
  const userId = req.session.userId;
  const playerIds = [match.player1_id, match.player2_id, match.player3_id, match.player4_id].filter(id => id);
  if (!playerIds.includes(userId)) {
    return res.status(403).send('Not authorized');
  }

  // Convert empty strings to null
  const pSets = player_a_sets === '' || player_a_sets === undefined ? null : parseInt(player_a_sets);
  const oppSets = player_b_sets === '' || player_b_sets === undefined ? null : parseInt(player_b_sets);

  // Upsert the pair result
  const existing = db().prepare(
    'SELECT * FROM match_pair_results WHERE match_id = ? AND player_a_id = ? AND player_b_id = ?'
  ).get(match.id, parseInt(player_a_id), parseInt(player_b_id));

  if (existing) {
    db().prepare(
      'UPDATE match_pair_results SET player_a_sets = ?, player_b_sets = ? WHERE id = ?'
    ).run(pSets, oppSets, existing.id);
  } else {
    db().prepare(
      'INSERT INTO match_pair_results (match_id, player_a_id, player_b_id, player_a_sets, player_b_sets) VALUES (?, ?, ?, ?, ?)'
    ).run(match.id, parseInt(player_a_id), parseInt(player_b_id), pSets, oppSets);
  }

  res.redirect(`/matches/${match.id}`);
});

// API endpoint for polling messages (live chat)
app.get('/api/messages/:matchId', requireAuth, (req, res) => {
  const after = parseInt(req.query.after) || 0;
  const messages = db().prepare(`
    SELECT m.*, u.nickname as sender_nickname, u.name as sender_name, u.surname as sender_surname
    FROM messages m
    JOIN users u ON m.user_id = u.id
    WHERE m.match_id = ? AND m.id > ?
    ORDER BY m.created_at ASC
  `).all(req.params.matchId, after);
  res.json(messages);
});

app.post('/matches/:id/result', requireAuth, (req, res) => {
  const match = db().prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
  if (!match || match.status !== 'confirmed') return res.status(400).send('Match not ready for results');
  
  const user = getUser(req.session.userId);
  const { p1_sets, p2_sets } = req.body;
  
  // Handle undefined values - convert to null for SQL
  const p1SetsVal = p1_sets === '' || p1_sets === undefined ? null : parseInt(p1_sets);
  const p2SetsVal = p2_sets === '' || p2_sets === undefined ? null : parseInt(p2_sets);
  
  // Validate score based on sets_to_win
  const setsToWin = match.sets_to_win || 2;
  
  function isValidScore(p1Sets, p2Sets, setsToWin) {
    // Check for draw (invalid)
    if (p1Sets === p2Sets) return false;
    
    // Player 1 wins only if they have exactly setsToWin and opponent has less
    if (p1Sets === setsToWin && p2Sets < setsToWin) return true;
    
    // Player 2 wins only if they have exactly setsToWin and opponent has less
    if (p2Sets === setsToWin && p1Sets < setsToWin) return true;
    
    return false;
  }
  
  // Check if both values are provided for validation
  if (p1SetsVal !== null && p2SetsVal !== null) {
    if (!isValidScore(p1SetsVal, p2SetsVal, setsToWin)) {
      if (p1SetsVal === p2SetsVal) {
        req.session.error = `Nieprawidłowy wynik! Remis jest niedozwolony.`;
      } else if (p1SetsVal < setsToWin && p2SetsVal < setsToWin) {
        req.session.error = `Nieprawidłowy wynik! Żaden z graczy nie wygrał wymaganej liczby setów (do ${setsToWin}).`;
      } else if (p1SetsVal > setsToWin || p2SetsVal > setsToWin) {
        req.session.error = `Nieprawidłowy wynik! Maksymalna liczba wygranych setów to ${setsToWin}.`;
      } else {
        req.session.error = `Nieprawidłowy wynik! Dla meczu do ${setsToWin} wygranych dozwolone wyniki: ${setsToWin}:0, ${setsToWin}:1` + (setsToWin >= 3 ? `, ${setsToWin}:2` : '');
      }
      return res.redirect(`/matches/${match.id}`);
    }
  }
  
  let result = db().prepare('SELECT * FROM match_results WHERE match_id = ?').get(match.id);
  if (!result) {
    db().prepare('INSERT INTO match_results (match_id, player1_sets, player2_sets) VALUES (?, ?, ?)').run(match.id, p1SetsVal, p2SetsVal);
    result = db().prepare('SELECT * FROM match_results WHERE match_id = ?').get(match.id);
    
    // Notify opponent that result was submitted and needs confirmation
    const opponentId = match.player1_id === user.id ? match.player2_id : match.player1_id;
    const opponent = getUser(opponentId);
    const opponentName = opponent.nickname || opponent.name + ' ' + opponent.surname;
    db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
      opponentId,
      'result',
      'Wynik meczu do potwierdzenia',
      `${user.nickname || user.name + ' ' + user.surname} wprowadził wynik meczu ${p1SetsVal}:${p2SetsVal}. Przejdź do szczegółów meczu aby potwierdzić wynik.`,
      `/matches/${match.id}`
    );
  } else {
    // Update sets if provided
    if (p1SetsVal !== null) db().prepare('UPDATE match_results SET player1_sets = ? WHERE id = ?').run(p1SetsVal, result.id);
    if (p2SetsVal !== null) db().prepare('UPDATE match_results SET player2_sets = ? WHERE id = ?').run(p2SetsVal, result.id);
    
    // Reset confirmations if result was updated
    const opponentId = match.player1_id === user.id ? match.player2_id : match.player1_id;
    if (match.player1_id === user.id) {
      db().prepare('UPDATE match_results SET player2_confirmed = 0 WHERE id = ?').run(result.id);
    } else {
      db().prepare('UPDATE match_results SET player1_confirmed = 0 WHERE id = ?').run(result.id);
    }
    
    // Notify opponent about updated result
    const opponent = getUser(opponentId);
    db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
      opponentId,
      'result',
      'Wynik meczu zaktualizowany',
      `${user.nickname || user.name + ' ' + user.surname} zaktualizował wynik meczu. Przejdź do szczegółów meczu aby potwierdzić nowy wynik.`,
      `/matches/${match.id}`
    );
  }
  
  res.redirect(`/matches/${match.id}`);
});

// ==================== LEAGUE JOIN ROUTES ====================

app.post('/leagues/:leagueId/join', requireAuth, (req, res) => {
  const user = getUser(req.session.userId);
  const league = db().prepare('SELECT * FROM leagues WHERE id = ?').get(req.params.leagueId);
  if (!league) return res.status(404).send('League not found');

  // Check if user already has membership in this league
  const existing = db().prepare('SELECT * FROM memberships WHERE user_id = ? AND league_id = ? AND status = "active"').get(user.id, league.id);
  if (existing) {
    return res.redirect('/dashboard');
  }

  // Create membership
  db().prepare('INSERT INTO memberships (user_id, league_id, status) VALUES (?, ?, ?)').run(user.id, league.id, 'active');
  
  // Notify user
  db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
    user.id,
    'league_join',
    'Dołączyłeś do ligi',
    `Dołączyłeś do ligi "${league.name}". Teraz możesz zapisywać się do sezonów.`,
    '/dashboard'
  );

  res.redirect('/dashboard');
});

app.post('/seasons/:seasonId/join', requireAuth, (req, res) => {
  const user = getUser(req.session.userId);
  const season = db().prepare('SELECT * FROM seasons WHERE id = ?').get(req.params.seasonId);
  if (!season) return res.status(404).send('Season not found');

  // Check if registration deadline has passed
  const now = new Date();
  const deadline = season.registration_deadline ? new Date(season.registration_deadline) : null;
  const isRegistrationOpen = !deadline || now <= deadline;

  if (isRegistrationOpen) {
    // Direct membership
    const existing = db().prepare('SELECT * FROM memberships WHERE user_id = ? AND season_id = ? AND status = "active"').get(user.id, season.id);
    if (!existing) {
      const league = db().prepare('SELECT * FROM leagues WHERE id = ?').get(season.league_id);
      db().prepare('INSERT INTO memberships (user_id, league_id, season_id, status) VALUES (?, ?, ?, ?)').run(user.id, league.id, season.id, 'active');
      db().prepare('UPDATE users SET season_id = ? WHERE id = ?').run(season.id, user.id);
      
      // Notify user
      db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
        user.id,
        'season_join',
        'Zapisałeś się do sezonu',
        `Zapisałeś się do sezonu "${season.name}" w lidze "${league.name}".`,
        '/dashboard'
      );
    }
    res.redirect('/dashboard');
  } else {
    // Registration closed - create join request
    const existingRequest = db().prepare('SELECT * FROM join_requests WHERE user_id = ? AND season_id = ? AND status = "pending"').get(user.id, season.id);
    if (!existingRequest) {
      db().prepare('INSERT INTO join_requests (user_id, season_id, message) VALUES (?, ?, ?)').run(user.id, season.id, req.body.message || '');
      
      // Notify admins
      const admins = db().prepare('SELECT * FROM users WHERE is_admin = 1').all();
      admins.forEach(admin => {
        db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
          admin.id,
          'join_request',
          'Nowe zgłoszenie do sezonu',
          `${user.name} ${user.surname} chce dołączyć do sezonu "${season.name}".`,
          '/admin/join-requests'
        );
      });
    }
    res.redirect('/dashboard');
  }
});

app.post('/seasons/:seasonId/request', requireAuth, (req, res) => {
  const user = getUser(req.session.userId);
  const season = db().prepare('SELECT * FROM seasons WHERE id = ?').get(req.params.seasonId);
  if (!season) return res.status(404).send('Season not found');

  const existingRequest = db().prepare('SELECT * FROM join_requests WHERE user_id = ? AND season_id = ? AND status = "pending"').get(user.id, season.id);
  if (!existingRequest) {
    db().prepare('INSERT INTO join_requests (user_id, season_id, message) VALUES (?, ?, ?)').run(user.id, season.id, req.body.message || '');
    
    // Notify admins
    const admins = db().prepare('SELECT * FROM users WHERE is_admin = 1').all();
    admins.forEach(admin => {
      db().prepare('INSERT INTO notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)').run(
        admin.id,
        'join_request',
        'Nowe zgłoszenie do sezonu',
        `${user.name} ${user.surname} chce dołączyć do sezonu "${season.name}".`,
        '/admin/join-requests'
      );
    });
  }
  res.redirect('/dashboard');
});

// ==================== ADMIN ROUTES ====================

app.get('/admin', requireAdmin, (req, res) => {
  const seasons = db().prepare('SELECT * FROM seasons ORDER BY created_at DESC').all();
  const users = db().prepare('SELECT * FROM users ORDER BY created_at DESC').all();
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);
  const season = getCurrentSeason();
  res.render('admin', { seasons, users, notifications, season, user: getUser(req.session.userId), page: 'admin' });
});

app.post('/admin/seasons', requireAdmin, (req, res) => {
  const { name, registration_deadline, league_id } = req.body;
  db().prepare('INSERT INTO seasons (name, registration_deadline, league_id) VALUES (?, ?, ?)').run(name, registration_deadline, league_id);
  res.redirect('/admin/seasons');
});

app.post('/admin/seasons/:id/activate', requireAdmin, (req, res) => {
  // Get the season to find its league_id
  const season = db().prepare('SELECT * FROM seasons WHERE id = ?').get(req.params.id);
  if (!season) {
    return res.status(404).send('Sezon nie znaleziony');
  }
  
  // Deactivate only seasons in the same league
  db().prepare('UPDATE seasons SET is_active = 0 WHERE league_id = ?').run(season.league_id);
  // Activate the selected season
  db().prepare('UPDATE seasons SET is_active = 1 WHERE id = ?').run(req.params.id);
  res.redirect('/admin/seasons');
});

app.get('/admin/join-requests', requireAdmin, (req, res) => {
  const requests = db().prepare(`
    SELECT jr.*, u.name, u.surname, u.email, s.name as season_name
    FROM join_requests jr
    JOIN users u ON jr.user_id = u.id
    JOIN seasons s ON jr.season_id = s.id
    WHERE jr.status = 'pending'
  `).all();
  
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);
  res.render('admin-requests', { requests, notifications, user: getUser(req.session.userId), page: 'admin' });
});

app.post('/admin/join-requests/:id/approve', requireAdmin, (req, res) => {
  const request = db().prepare('SELECT * FROM join_requests WHERE id = ?').get(req.params.id);
  db().prepare('UPDATE join_requests SET status = ? WHERE id = ?').run('approved', req.params.id);
  db().prepare('UPDATE users SET season_id = ? WHERE id = ?').run(request.season_id, request.user_id);
  res.redirect('/admin/join-requests');
});

app.post('/admin/join-requests/:id/reject', requireAdmin, (req, res) => {
  db().prepare('UPDATE join_requests SET status = ? WHERE id = ?').run('rejected', req.params.id);
  res.redirect('/admin/join-requests');
});

// Admin - Announcements
app.get('/admin/announcements', requireAdmin, (req, res) => {
  const announcements = db().prepare('SELECT * FROM announcements ORDER BY created_at DESC').all();
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);
  const season = getCurrentSeason();
  res.render('admin-announcements', { announcements, notifications, season, user: getUser(req.session.userId), page: 'admin' });
});

app.post('/admin/announcements', requireAdmin, (req, res) => {
  const { title, content, is_active } = req.body;
  db().prepare('INSERT INTO announcements (title, content, is_active) VALUES (?, ?, ?)').run(title, content, is_active === '1' ? 1 : 0);
  res.redirect('/admin/announcements');
});

app.post('/admin/announcements/:id/toggle', requireAdmin, (req, res) => {
  const announcement = db().prepare('SELECT * FROM announcements WHERE id = ?').get(req.params.id);
  if (announcement) {
    db().prepare('UPDATE announcements SET is_active = ? WHERE id = ?').run(announcement.is_active ? 0 : 1, req.params.id);
  }
  res.redirect('/admin/announcements');
});

app.post('/admin/announcements/:id/edit', requireAdmin, (req, res) => {
  const { title, content, is_active } = req.body;
  db().prepare('UPDATE announcements SET title = ?, content = ?, is_active = ?, updated_at = datetime("now") WHERE id = ?').run(title, content, is_active === '1' ? 1 : 0, req.params.id);
  res.redirect('/admin/announcements');
});

app.post('/admin/announcements/:id/delete', requireAdmin, (req, res) => {
  db().prepare('DELETE FROM announcements WHERE id = ?').run(req.params.id);
  db().prepare('DELETE FROM user_dismissed_announcements WHERE announcement_id = ?').run(req.params.id);
  res.redirect('/admin/announcements');
});

// Admin - Leagues
app.get('/admin/leagues', requireAdmin, (req, res) => {
  const leagues = db().prepare('SELECT * FROM leagues ORDER BY created_at DESC').all();
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);
  const season = getCurrentSeason();
  res.render('admin-leagues', { leagues, notifications, season, user: getUser(req.session.userId), page: 'admin-leagues' });
});

app.post('/admin/leagues', requireAdmin, (req, res) => {
  const { name, description } = req.body;
  db().prepare('INSERT INTO leagues (name, description) VALUES (?, ?)').run(name, description);
  res.redirect('/admin/leagues');
});

app.post('/admin/leagues/:id/delete', requireAdmin, (req, res) => {
  db().prepare('DELETE FROM leagues WHERE id = ?').run(req.params.id);
  res.redirect('/admin/leagues');
});

// Admin - Seasons
app.get('/admin/seasons', requireAdmin, (req, res) => {
  const seasons = db().prepare('SELECT s.*, l.name as league_name FROM seasons s LEFT JOIN leagues l ON s.league_id = l.id ORDER BY s.created_at DESC').all();
  const leagues = db().prepare('SELECT * FROM leagues WHERE is_active = 1 ORDER BY name').all();
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);
  const season = getCurrentSeason();
  res.render('admin-seasons', { seasons, leagues, notifications, season, user: getUser(req.session.userId), page: 'admin-seasons' });
});

// Admin - Users
app.get('/admin/users', requireAdmin, (req, res) => {
  const users = db().prepare(`
    SELECT u.*,
           GROUP_CONCAT(DISTINCT l.name) as league_name,
           GROUP_CONCAT(DISTINCT s.name) as season_name,
           GROUP_CONCAT(DISTINCT l.id) as league_id,
           GROUP_CONCAT(DISTINCT s.id) as season_id
    FROM users u
    LEFT JOIN memberships m ON m.user_id = u.id AND m.status = 'active'
    LEFT JOIN leagues l ON m.league_id = l.id
    LEFT JOIN seasons s ON m.season_id = s.id
    GROUP BY u.id
    ORDER BY u.created_at DESC
  `).all();
  const seasons = db().prepare('SELECT * FROM seasons ORDER BY created_at DESC').all();
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);
  const season = getCurrentSeason();
  res.render('admin-users', { users, seasons, notifications, season, user: getUser(req.session.userId), page: 'admin-users' });
});

// Admin - Edit User
app.post('/admin/users/:id/edit', requireAdmin, (req, res) => {
  const { name, surname, email, nickname, isAdmin } = req.body;
  try {
    db().prepare(`
      UPDATE users
      SET name = ?, surname = ?, email = ?, nickname = ?, is_admin = ?
      WHERE id = ?
    `).run(name, surname, email, nickname, isAdmin ? 1 : 0, req.params.id);
    res.json({ success: true });
  } catch (error) {
    res.json({ success: false, error: error.message });
  }
});

// Admin - Kick user from season
app.post('/admin/users/:id/kick-season', requireAdmin, (req, res) => {
  try {
    // Usuń członkostwo w sezonie
    db().prepare('DELETE FROM memberships WHERE user_id = ? AND season_id IS NOT NULL').run(req.params.id);
    // Zaktualizuj user.season_id na NULL
    db().prepare('UPDATE users SET season_id = NULL WHERE id = ?').run(req.params.id);
    res.json({ success: true });
  } catch (error) {
    res.json({ success: false, error: error.message });
  }
});

// Admin - Kick user from league
app.post('/admin/users/:id/kick-league', requireAdmin, (req, res) => {
  try {
    // Usuń wszystkie członkostwa użytkownika
    db().prepare('DELETE FROM memberships WHERE user_id = ?').run(req.params.id);
    // Zaktualizuj user - wyczyść league_id i season_id
    db().prepare('UPDATE users SET league_id = NULL, season_id = NULL WHERE id = ?').run(req.params.id);
    res.json({ success: true });
  } catch (error) {
    res.json({ success: false, error: error.message });
  }
});

// Admin - Memberships Overview
app.get('/admin/memberships', requireAdmin, (req, res) => {
  const memberships = db().prepare(`
    SELECT
      u.id as user_id,
      u.name as user_name,
      u.surname as user_surname,
      u.email as user_email,
      GROUP_CONCAT(DISTINCT l.name) as league_names,
      GROUP_CONCAT(DISTINCT s.name) as season_names,
      GROUP_CONCAT(DISTINCT l.id) as league_ids,
      GROUP_CONCAT(DISTINCT s.id) as season_ids,
      MIN(m.joined_at) as first_joined,
      MAX(m.joined_at) as last_joined
    FROM users u
    INNER JOIN memberships m ON m.user_id = u.id AND m.status = 'active'
    LEFT JOIN leagues l ON m.league_id = l.id
    LEFT JOIN seasons s ON m.season_id = s.id
    GROUP BY u.id
    ORDER BY last_joined DESC
  `).all();
  
  const leagues = db().prepare('SELECT * FROM leagues ORDER BY name').all();
  const seasons = db().prepare('SELECT * FROM seasons ORDER BY created_at DESC').all();
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);
  const season = getCurrentSeason();
  
  res.render('admin-memberships', {
    memberships,
    leagues,
    seasons,
    notifications,
    season,
    user: getUser(req.session.userId),
    page: 'admin-memberships'
  });
});

// Admin - All Matches
app.get('/admin/matches', requireAdmin, (req, res) => {
  const matches = db().prepare(`
    SELECT m.*, 
           u1.nickname as p1_nickname, u1.name as p1_name, u1.surname as p1_surname,
           u2.nickname as p2_nickname, u2.name as p2_name, u2.surname as p2_surname,
           mr.player1_sets, mr.player2_sets, mr.player1_confirmed, mr.player2_confirmed,
           l.name as league_name
    FROM matches m
    JOIN users u1 ON m.player1_id = u1.id
    LEFT JOIN users u2 ON m.player2_id = u2.id
    LEFT JOIN match_results mr ON mr.match_id = m.id
    LEFT JOIN leagues l ON m.league_id = l.id
    ORDER BY m.created_at DESC
  `).all();
  
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);
  const season = getCurrentSeason();
  
  res.render('admin-matches', { matches, notifications, season, user: getUser(req.session.userId), page: 'admin-matches' });
});

// Admin - Edit Match
app.get('/admin/matches/:id/edit', requireAdmin, (req, res) => {
  const match = db().prepare(`
    SELECT m.*, 
           u1.nickname as p1_nickname, u1.name as p1_name, u1.surname as p1_surname,
           u2.nickname as p2_nickname, u2.name as p2_name, u2.surname as p2_surname
    FROM matches m
    JOIN users u1 ON m.player1_id = u1.id
    LEFT JOIN users u2 ON m.player2_id = u2.id
    WHERE m.id = ?
  `).get(req.params.id);
  
  if (!match) return res.status(404).send('Match not found');
  
  const result = db().prepare('SELECT * FROM match_results WHERE match_id = ?').get(match.id);
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);
  const season = getCurrentSeason();
  const users = db().prepare('SELECT * FROM users WHERE season_id = ? ORDER BY name, surname').all(season?.id);
  
  res.render('admin-match-edit', { match, result, notifications, season, users, user: getUser(req.session.userId), page: 'admin-matches' });
});

// Admin - Update Match
app.post('/admin/matches/:id/edit', requireAdmin, (req, res) => {
  const { status, player1_sets, player2_sets, sets_to_win } = req.body;
  
  // Update match
  db().prepare('UPDATE matches SET status = ?, sets_to_win = ? WHERE id = ?').run(status, sets_to_win, req.params.id);
  
  // Update or create result
  let result = db().prepare('SELECT * FROM match_results WHERE match_id = ?').get(req.params.id);
  if (result) {
    db().prepare('UPDATE match_results SET player1_sets = ?, player2_sets = ? WHERE id = ?').run(player1_sets, player2_sets, result.id);
  } else {
    db().prepare('INSERT INTO match_results (match_id, player1_sets, player2_sets) VALUES (?, ?, ?)').run(req.params.id, player1_sets, player2_sets);
  }
  
  res.redirect('/admin/matches');
});

// Admin - Delete Match
app.post('/admin/matches/:id/delete', requireAdmin, (req, res) => {
  db().prepare('DELETE FROM messages WHERE match_id = ?').run(req.params.id);
  db().prepare('DELETE FROM match_results WHERE match_id = ?').run(req.params.id);
  db().prepare('DELETE FROM match_sets WHERE match_id = ?').run(req.params.id);
  db().prepare('DELETE FROM matches WHERE id = ?').run(req.params.id);
  res.redirect('/admin/matches');
});

// ==================== PROFILE ====================

app.get('/profile', requireAuth, (req, res) => {
  const user = getUser(req.session.userId);
  const season = getCurrentSeason();
  const stats = season ? db().prepare(`
    SELECT COUNT(*) as total_matches,
           SUM(CASE WHEN (player1_id = ? AND mr.player1_sets > mr.player2_sets) OR (player2_id = ? AND mr.player2_sets > mr.player1_sets) THEN 1 ELSE 0 END) as wins,
           SUM(CASE WHEN (player1_id = ? AND mr.player1_sets < mr.player2_sets) OR (player2_id = ? AND mr.player2_sets < mr.player1_sets) THEN 1 ELSE 0 END) as losses
    FROM matches m
    LEFT JOIN match_results mr ON mr.match_id = m.id
    WHERE m.status = 'completed' AND (m.player1_id = ? OR m.player2_id = ?)
  `).get(user.id, user.id, user.id, user.id, user.id, user.id) : { total_matches: 0, wins: 0, losses: 0 };
  
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(user.id);
  res.render('profile', { user, season, stats, notifications, page: 'profile' });
});

app.post('/profile', requireAuth, (req, res) => {
  const { nickname, phone } = req.body;
  db().prepare('UPDATE users SET nickname = ?, phone = ? WHERE id = ?').run(nickname, phone, req.session.userId);
  res.redirect('/profile');
});

// ==================== RANKING ====================

app.get('/ranking', (req, res) => {
  const season = getCurrentSeason();
  let players = [];
  
  if (season) {
    // Get all players in the season with their match statistics
    players = db().prepare(`
      SELECT u.id, u.name, u.surname, u.nickname,
             COUNT(DISTINCT m.id) as matches_played,
             SUM(CASE WHEN m.status = 'completed' AND 
                      ((m.player1_id = u.id AND COALESCE(mr.player1_sets, 0) > COALESCE(mr.player2_sets, 0)) OR 
                       (m.player2_id = u.id AND COALESCE(mr.player2_sets, 0) > COALESCE(mr.player1_sets, 0))) 
                      THEN 1 ELSE 0 END) as wins,
             SUM(CASE WHEN m.status = 'completed' AND 
                      ((m.player1_id = u.id AND COALESCE(mr.player1_sets, 0) < COALESCE(mr.player2_sets, 0)) OR 
                       (m.player2_id = u.id AND COALESCE(mr.player2_sets, 0) < COALESCE(mr.player1_sets, 0))) 
                      THEN 1 ELSE 0 END) as losses,
             SUM(CASE WHEN m.status = 'completed' AND m.player1_id = u.id THEN COALESCE(mr.player1_sets, 0) 
                      WHEN m.status = 'completed' AND m.player2_id = u.id THEN COALESCE(mr.player2_sets, 0) ELSE 0 END) as sets_won,
             SUM(CASE WHEN m.status = 'completed' AND m.player1_id = u.id THEN COALESCE(mr.player2_sets, 0) 
                      WHEN m.status = 'completed' AND m.player2_id = u.id THEN COALESCE(mr.player1_sets, 0) ELSE 0 END) as sets_lost
      FROM users u
      LEFT JOIN matches m ON (m.player1_id = u.id OR m.player2_id = u.id) 
                          AND m.season_id = ? 
                          AND m.status = 'completed' 
                          AND m.is_ranking = 1
      LEFT JOIN match_results mr ON mr.match_id = m.id
      WHERE u.season_id = ?
      GROUP BY u.id
      ORDER BY wins DESC, (sets_won - sets_lost) DESC, matches_played DESC
    `).all(season.id, season.id);
    
    // Calculate win percentage for each player
    players = players.map(p => ({
      ...p,
      win_percentage: p.matches_played > 0 ? Math.round((p.wins / p.matches_played) * 100) : 0
    }));
  }
  
  const currentUser = req.session.userId ? getUser(req.session.userId) : null;
  const notifications = currentUser ? db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(currentUser.id) : [];

  res.render('ranking', { 
    season, 
    players,
    notifications,
    user: currentUser,
    page: 'ranking'
  });
});

// ==================== JOIN REQUEST ====================

app.post('/join-request', requireAuth, (req, res) => {
  const { message } = req.body;
  const season = getCurrentSeason();
  if (!season) return res.redirect('/dashboard');
  
  db().prepare('INSERT INTO join_requests (user_id, season_id, message) VALUES (?, ?, ?)').run(req.session.userId, season.id, message);
  res.redirect('/dashboard');
});

// ==================== TOURNAMENTS ====================

// Tournaments list
app.get('/tournaments', (req, res) => {
  const tournaments = db().prepare(`
    SELECT t.*, 
           COUNT(tp.id) as participant_count
    FROM tournaments t
    LEFT JOIN tournament_participants tp ON tp.tournament_id = t.id
    WHERE t.is_active = 1
    GROUP BY t.id
    ORDER BY t.start_date DESC
  `).all();
  
  const currentUser = req.session.userId ? getUser(req.session.userId) : null;
  const notifications = currentUser ? db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(currentUser.id) : [];
  
  res.render('tournaments', { tournaments, user: currentUser, notifications, page: 'tournaments' });
});

// Tournament details
app.get('/tournaments/:id', (req, res) => {
  const tournament = db().prepare('SELECT * FROM tournaments WHERE id = ?').get(req.params.id);
  if (!tournament) return res.status(404).send('Turniej nie znaleziony');
  
  const participants = db().prepare(`
    SELECT tp.*, u.name, u.surname, u.nickname
    FROM tournament_participants tp
    JOIN users u ON u.id = tp.user_id
    WHERE tp.tournament_id = ?
    ORDER BY tp.seed ASC
  `).all(tournament.id);
  
  const matches = db().prepare(`
    SELECT tm.*, 
           u1.name as player1_name, u1.surname as player1_surname, u1.nickname as player1_nickname,
           u2.name as player2_name, u2.surname as player2_surname, u2.nickname as player2_nickname,
           w.name as winner_name, w.surname as winner_surname, w.nickname as winner_nickname
    FROM tournament_matches tm
    LEFT JOIN users u1 ON u1.id = tm.player1_id
    LEFT JOIN users u2 ON u2.id = tm.player2_id
    LEFT JOIN users w ON w.id = tm.winner_id
    WHERE tm.tournament_id = ?
    ORDER BY tm.round ASC, tm.match_order ASC
  `).all(tournament.id);
  
  const currentUser = req.session.userId ? getUser(req.session.userId) : null;
  const isParticipant = currentUser ? participants.some(p => p.user_id === currentUser.id) : false;
  const notifications = currentUser ? db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(currentUser.id) : [];
  
  res.render('tournament-detail', { 
    tournament, 
    participants, 
    matches, 
    user: currentUser, 
    isParticipant,
    notifications,
    page: 'tournaments'
  });
});

// Join tournament
app.post('/tournaments/:id/join', requireAuth, (req, res) => {
  const tournament = db().prepare('SELECT * FROM tournaments WHERE id = ?').get(req.params.id);
  if (!tournament) return res.status(404).send('Turniej nie znaleziony');
  
  // Check if registration is still open
  if (tournament.registration_deadline && new Date(tournament.registration_deadline) < new Date()) {
    return res.status(400).send('Rejestracja na turniej została zakończona');
  }
  
  // Check if max participants reached
  const participantCount = db().prepare('SELECT COUNT(*) as count FROM tournament_participants WHERE tournament_id = ?').get(tournament.id).count;
  if (tournament.max_participants && participantCount >= tournament.max_participants) {
    return res.status(400).send('Turniej jest już pełny');
  }
  
  // Check if already joined
  const existing = db().prepare('SELECT * FROM tournament_participants WHERE tournament_id = ? AND user_id = ?').get(tournament.id, req.session.userId);
  if (existing) return res.status(400).send('Jesteś już zapisany na ten turniej');
  
  // Add participant
  db().prepare('INSERT INTO tournament_participants (tournament_id, user_id) VALUES (?, ?)').run(tournament.id, req.session.userId);
  
  // Notify tournament organizer (if we had one)
  res.redirect(`/tournaments/${tournament.id}`);
});

// Admin - Create tournament
app.get('/admin/tournaments/new', requireAdmin, (req, res) => {
  const currentUser = getUser(req.session.userId);
  const notifications = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(currentUser.id);
  res.render('admin-tournament-new', { user: currentUser, notifications, page: 'admin' });
});

app.post('/admin/tournaments/new', requireAdmin, (req, res) => {
  const { name, description, tournament_type, start_date, end_date, registration_deadline, max_participants } = req.body;
  db().prepare(`
    INSERT INTO tournaments (name, description, tournament_type, start_date, end_date, registration_deadline, max_participants)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(name, description, tournament_type || 'single_elimination', start_date, end_date, registration_deadline, max_participants);
  res.redirect('/tournaments');
});

// Admin - Generate tournament bracket
app.post('/admin/tournaments/:id/generate-bracket', requireAdmin, (req, res) => {
  const tournament = db().prepare('SELECT * FROM tournaments WHERE id = ?').get(req.params.id);
  if (!tournament) return res.status(404).send('Turniej nie znaleziony');
  
  // Get participants
  const participants = db().prepare(`
    SELECT tp.*, u.name, u.surname, u.nickname
    FROM tournament_participants tp
    JOIN users u ON u.id = tp.user_id
    WHERE tp.tournament_id = ?
    ORDER BY tp.seed ASC, u.surname ASC
  `).all(tournament.id);
  
  if (participants.length < 2) {
    return res.status(400).send('Potrzebne są co najmniej 2 uczestnicy do wygenerowania drabinki');
  }
  
  // Clear existing matches
  db().prepare('DELETE FROM tournament_matches WHERE tournament_id = ?').run(tournament.id);
  
  // Generate single elimination bracket
  const totalRounds = Math.ceil(Math.log2(participants.length));
  let matchOrder = 1;
  
  // First round
  const firstRoundMatches = Math.ceil(participants.length / 2);
  for (let i = 0; i < firstRoundMatches; i++) {
    const player1 = participants[i * 2];
    const player2 = participants[i * 2 + 1];
    
    db().prepare(`
      INSERT INTO tournament_matches (tournament_id, round, match_order, player1_id, player2_id)
      VALUES (?, 1, ?, ?, ?)
    `).run(tournament.id, matchOrder++, player1?.user_id || null, player2?.user_id || null);
  }
  
  // Generate subsequent rounds (empty matches)
  let matchesInRound = firstRoundMatches;
  for (let round = 2; round <= totalRounds; round++) {
    matchesInRound = Math.ceil(matchesInRound / 2);
    for (let i = 0; i < matchesInRound; i++) {
      db().prepare(`
        INSERT INTO tournament_matches (tournament_id, round, match_order)
        VALUES (?, ?, ?)
      `).run(tournament.id, matchOrder++, round);
    }
  }
  
  res.redirect(`/tournaments/${tournament.id}`);
});

// Admin - Update tournament match result
app.post('/admin/tournaments/:tournamentId/matches/:matchId/update', requireAdmin, (req, res) => {
  const { player1_score, player2_score, winner_id } = req.body;
  const match = db().prepare('SELECT * FROM tournament_matches WHERE id = ? AND tournament_id = ?').get(req.params.matchId, req.params.tournamentId);
  if (!match) return res.status(404).send('Mecz nie znaleziony');
  
  db().prepare(`
    UPDATE tournament_matches 
    SET player1_score = ?, player2_score = ?, winner_id = ?, status = 'completed'
    WHERE id = ?
  `).run(player1_score, player2_score, winner_id || null, match.id);
  
  // Advance winner to next round
  if (winner_id) {
    const nextMatch = db().prepare(`
      SELECT * FROM tournament_matches 
      WHERE tournament_id = ? AND round = ? AND match_order = ?
    `).get(req.params.tournamentId, match.round + 1, Math.ceil(match.match_order / 2));
    
    if (nextMatch) {
      const isPlayer1Slot = match.match_order % 2 === 1;
      if (isPlayer1Slot) {
        db().prepare('UPDATE tournament_matches SET player1_id = ? WHERE id = ?').run(winner_id, nextMatch.id);
      } else {
        db().prepare('UPDATE tournament_matches SET player2_id = ? WHERE id = ?').run(winner_id, nextMatch.id);
      }
    }
  }
  
  res.redirect(`/tournaments/${req.params.tournamentId}`);
});

// Start server
async function startServer() {
  await initDatabase();
  app.listen(PORT, () => {
    console.log(`GSL server running on http://localhost:${PORT}`);
  });
}

startServer().catch(console.error);
