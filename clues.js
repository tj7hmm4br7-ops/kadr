(() => {
  const screen = document.getElementById("cluesScreen");
  const find = selector => screen.querySelector(selector);
  const form = find("#cluesForm"), input = find("#cluesInput"), submit = form.querySelector("button");
  const status = find("#cluesStatus"), hint = find("#cluesHint"), still = find("#cluesStill");
  const replay = find("#cluesReplay"), history = find("#cluesHistory");
  const choices = element("div");
  choices.className = "clues-choices";
  choices.hidden = true;
  choices.setAttribute("role", "group");
  choices.setAttribute("aria-label", "Одноимённые фильмы");
  status.after(choices);
  const maxGuesses = 10, hintUnlock = 5;
  let catalog, puzzles, loading, target, guesses = [], usedHint = false, ended = false, searching = false;
  const fetchedFilms = new Map();

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function media(path, size) {
    if (!path) return "";
    return path.startsWith("img/") ? path : "https://image.tmdb.org/t/p/" + size + path;
  }

  function picture(path, size, className) {
    const image = element("img", "", className);
    image.alt = "";
    image.loading = "lazy";
    if (path) image.src = media(path, size);
    return image;
  }

  async function loadCatalog() {
    if (!loading) {
      loading = fetch("data/clue-films.json?v=2").then(response => {
        if (!response.ok) throw new Error("catalog");
        return response.json();
      }).then(({ films, puzzleIds }) => {
        if (!Array.isArray(films) || !Array.isArray(puzzleIds)) throw new Error("catalog");
        const byId = new Map(films.map(film => [film.id, film]));
        puzzles = puzzleIds.map(id => byId.get(id)).filter(Boolean);
        if (puzzles.length < 2) throw new Error("catalog");
        catalog = films;
      }).catch(error => { loading = null; throw error; });
    }
    await loading;
  }

  function refresh() {
    input.disabled = !target || ended;
    submit.disabled = input.disabled || searching;
    hint.disabled = !target || ended || usedHint || guesses.length < hintUnlock;
    find("#cluesCount").textContent = guesses.length + " / " + maxGuesses;
    find("#cluesHintNote").textContent = usedHint ? "Кадр открыт" : guesses.length < hintUnlock ? "После пятой догадки" : "";
    replay.textContent = target ? "Играть ещё" : "Повторить загрузку";
    replay.classList.toggle("hidden", !!target && !ended);
  }

  function nextPuzzle() {
    const pool = puzzles.filter(film => film.id !== target?.id);
    target = pool[Math.floor(Math.random() * pool.length)];
    guesses = [];
    ended = usedHint = false;
    history.replaceChildren();
    clearChoices();
    status.textContent = input.value = "";
    still.classList.add("hidden");
    still.removeAttribute("src");
    refresh();
  }

  function comparison(label, value, expected, format, near = 0) {
    if (value == null) return [label, "Нет данных", ""];
    if (expected == null) return [label, format(value), ""];
    if (value === expected) return [label, format(value) + " ✓", "clues-hit"];
    if (typeof value !== "number") return [label, format(value), ""];
    const arrow = expected > value ? " ↑" : " ↓";
    return [label, format(value) + arrow, Math.abs(expected - value) <= near ? "clues-near" : ""];
  }

  function people(label, credits, answer) {
    const section = element("section");
    const cards = element("div", "", "clues-people");
    const ids = new Set(answer.map(person => person.id));
    if (!credits.length) cards.append(element("small", "Нет данных"));
    for (const person of credits) {
      const hit = ids.has(person.id);
      const card = element("div", "", hit ? "clues-person clues-hit" : "clues-person");
      if (person.photo) card.append(picture(person.photo, "w185"));
      card.append(element("strong", person.name), element("small", hit ? "✓ Совпало" : "Нет совпадения"));
      cards.append(card);
    }
    section.append(element("h4", label), cards);
    return section;
  }

  function renderGuess(film) {
    const article = element("article", "", "clues-attempt");
    const top = element("div", "", "clues-attempt-top");
    const body = element("div", "", "clues-attempt-data");
    const fields = element("dl", "", "clues-fields");
    const genreIds = new Set(target.genres.map(genre => genre.id));
    const genres = film.genres.filter(genre => genreIds.has(genre.id));
    const studioHit = !!film.studio && film.studio.id === target.studio?.id;
    const money = value => value >= 1e9
      ? "$" + (value / 1e9).toLocaleString("ru", { maximumFractionDigits: 2 }) + " млрд"
      : "$" + Math.round(value / 1e6) + " млн";
    const tiles = [
      comparison("Год", film.year, target.year, String, 5),
      ["Общие жанры", genres.map(genre => genre.name).join(", ") || "Нет совпадений", genres.length ? "clues-hit" : ""],
      ["Студия", film.studio ? film.studio.name + (studioHit ? " ✓" : "") : "Нет данных", studioHit ? "clues-hit" : ""],
      comparison("Мировые сборы", film.gross, target.gross, money, 1e8),
      comparison("Оценка зрителей", film.score, target.score, value => value + " / 100", 5),
      comparison("Возрастной рейтинг (США)", film.cert, target.cert, String),
    ];
    for (const [title, text, state] of tiles) {
      const tile = element("div", "", ["clues-field", state].filter(Boolean).join(" "));
      if (title === "Студия" && film.studio?.logo) {
        tile.classList.add("clues-studio");
        tile.append(picture(film.studio.logo, "w92"));
      }
      tile.append(element("dt", title), element("dd", text));
      fields.append(tile);
    }
    body.append(element("h3", film.ru), fields);
    top.append(picture(film.poster, "w342", "clues-poster"), body);
    const credits = element("div", "", "clues-credits");
    credits.append(people("Режиссёр", film.directors, target.directors), people("Актёрский состав", film.cast, target.cast));
    article.append(top, credits);
    history.prepend(article);
  }

  const normalize = text => text.toLowerCase().replaceAll("ё", "е").replace(/[^\p{L}\p{N}]+/gu, "");
  const lookup = (path, params) => tmdb(path, { ...params, api_key: DEFAULT_KEY }, { signal: AbortSignal.timeout(7000) });

  async function searchMovie(title, year) {
    const value = normalize(title);
    const matchesName = name => name && normalize(name) === value;
    const local = catalog.filter(film => (!year || film.year === year) && [film.ru, film.en, film.original].some(matchesName));
    if (local.length > 1) return { choices: local };
    if (local.length) return { film: local[0] };
    const language = /\p{Script=Cyrillic}/u.test(title) ? "ru-RU" : "en-US";
    const { results } = await lookup("/search/movie", { query: title, language, include_adult: false, ...(year ? { year } : {}) });
    const matches = results.filter(film => film.release_date && (!year || +film.release_date.slice(0, 4) === year) &&
      [film.title, film.original_title].some(matchesName));
    const unique = [...new Map(matches.map(film => [film.id, film])).values()];
    if (unique.length > 1) return { choices: unique.map(film => ({
      id: film.id, ru: film.title, original: film.original_title,
      year: +film.release_date.slice(0, 4), poster: film.poster_path,
    })) };
    return unique.length ? { film: await loadGuess(unique[0].id, +unique[0].release_date.slice(0, 4)) } : {};
  }

  async function loadGuess(id, year) {
    const known = catalog.find(film => film.id === id) || fetchedFilms.get(id);
    if (known) return known;
    const details = await lookup("/movie/" + id, { language: "ru-RU", append_to_response: "credits,release_dates" });
    const person = p => ({ id: p.id, name: p.name, photo: p.profile_path });
    const dates = details.release_dates?.results.find(country => country.iso_3166_1 === "US")?.release_dates || [];
    const cert = dates.find(date => date.type === 3 && date.certification)?.certification || dates.find(date => date.certification)?.certification || null;
    const companies = details.production_companies || [];
    const studio = companies.find(c => c.logo_path) || companies[0];
    const film = { id: details.id, ru: details.title, year, poster: details.poster_path,
      genres: details.genres || [], directors: (details.credits?.crew || []).filter(p => p.job === "Director").map(person),
      cast: (details.credits?.cast || []).slice(0, 5).map(person),
      studio: studio ? { id: studio.id, name: studio.name, logo: studio.logo_path } : null,
      gross: details.revenue || null, score: details.vote_count ? Math.round(details.vote_average * 10) : null, cert };
    fetchedFilms.set(film.id, film);
    return film;
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!target || ended || searching) return;
    const entered = input.value.trim();
    clearChoices();
    if (!normalize(entered)) return;
    searching = true;
    refresh();
    status.textContent = "Ищу фильм…";
    let film;
    try {
      const dated = entered.match(/^(.+?)\s*\((\d{4})\)$/);
      const found = dated ? await searchMovie(dated[1], +dated[2]) : await searchMovie(entered, null);
      if (found.choices && input.value.trim() === entered) { showChoices(found.choices, entered); return; }
      if (input.value.trim() !== entered) return;
      film = found.film;
      if (!film) {
        status.textContent = "Фильм не найден. Проверь название или введи его на другом языке.";
        return;
      }
    } catch {
      status.textContent = "Поиск фильмов сейчас недоступен. Попробуй ещё раз.";
      return;
    } finally {
      searching = false;
      refresh();
    }
    submitGuess(film, entered);
  });

  function submitGuess(film, entered) {
    clearChoices();
    if (guesses.includes(film.id)) { status.textContent = "Этот фильм уже был."; return; }
    guesses.push(film.id);
    if (input.value.trim() === entered) input.value = "";
    renderGuess(film);
    const won = film.id === target.id;
    ended = won || guesses.length >= maxGuesses;
    status.textContent = won ? "Угадано! «" + target.ru + "»" : ended ? "Загаданный фильм — «" + target.ru + "»" : "";
    refresh();
    if (!ended) input.focus();
  }

  function clearChoices() {
    choices.hidden = true;
    choices.replaceChildren();
  }

  input.addEventListener("input", () => {
    if (!choices.hidden) { clearChoices(); status.textContent = ""; }
  });

  function showChoices(films, entered) {
    status.textContent = "Какой фильм ты имел в виду?";
    for (const film of [...films].sort((a, b) => b.year - a.year)) {
      const button = element("button", "", "secondary clues-choice");
      button.type = "button";
      if (film.poster) button.append(picture(film.poster, "w92"));
      const description = element("span");
      description.append(element("strong", film.ru + " (" + film.year + ")"));
      const original = film.original || film.en;
      if (original && normalize(original) !== normalize(film.ru)) description.append(element("small", original));
      button.append(description);
      button.addEventListener("click", async () => {
        if (searching || ended || choices.hidden) return;
        searching = true;
        choices.querySelectorAll("button").forEach(candidate => { candidate.disabled = true; });
        refresh();
        status.textContent = "Загружаю фильм…";
        try {
          const selected = await loadGuess(film.id, film.year);
          if (input.value.trim() === entered) submitGuess(selected, entered);
        } catch {
          status.textContent = "Не удалось загрузить фильм. Попробуй ещё раз.";
        } finally {
          searching = false;
          choices.querySelectorAll("button").forEach(candidate => { candidate.disabled = false; });
          refresh();
        }
      });
      choices.append(button);
    }
    choices.hidden = false;
    choices.querySelector("button")?.focus();
  }

  hint.addEventListener("click", () => {
    if (hint.disabled) return;
    usedHint = true;
    still.src = media(target.still, "w780");
    still.classList.remove("hidden");
    refresh();
  });
  still.addEventListener("error", () => {
    if (!usedHint) return;
    still.classList.add("hidden");
    usedHint = false;
    status.textContent = "Кадр не загрузился. Попробуй ещё раз.";
    refresh();
  });
  replay.addEventListener("click", () => catalog ? nextPuzzle() : window.openClues());

  window.openClues = async () => {
    show("cluesScreen");
    if (target) return;
    status.textContent = "Загружаю фильмы…";
    replay.classList.add("hidden");
    try {
      await loadCatalog();
      if (!target) nextPuzzle();
    } catch {
      status.textContent = "Не удалось загрузить фильмы.";
      refresh();
    }
  };
})();
