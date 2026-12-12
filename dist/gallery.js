(async () => {
  const gallery = document.getElementById('photo-gallery');
  const ready = () => document.documentElement.classList.add('gallery-ready');
  const alt = name => name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
  const photoWord = count => count === 1 ? 'zdjęcie' : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? 'zdjęcia' : 'zdjęć';

  function makeHeading(kickerText, titleText) {
    const heading = document.createElement('div');
    heading.className = 'portfolio-heading';
    const kicker = document.createElement('p');
    kicker.className = 'portfolio-kicker';
    kicker.textContent = kickerText;
    const title = document.createElement('h1');
    title.textContent = titleText;
    heading.append(kicker, title);
    return heading;
  }

  function showCategories(categories, imagesByName) {
    gallery.replaceChildren(makeHeading('WIKTOR KONOPKA · FOTOGRAFIA', 'PORTFOLIO'));
    const intro = document.createElement('p');
    intro.className = 'category-intro';
    intro.textContent = 'WYBIERZ KATEGORIĘ';
    gallery.append(intro);
    const list = document.createElement('div');
    list.className = 'category-list';
    categories.forEach(category => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'category-tile';
      const cover = imagesByName.get(category.cover) || imagesByName.get(category.photos[0]);
      if (cover) {
        const image = document.createElement('img');
        image.src = cover.sources[1]?.src || cover.original;
        image.alt = '';
        image.loading = 'lazy';
        card.append(image);
      }
      const shade = document.createElement('span');
      shade.className = 'category-shade';
      const title = document.createElement('span');
      title.className = 'category-title';
      title.textContent = category.name;
      const count = document.createElement('span');
      count.className = 'category-count';
      count.textContent = `${category.photos.length} ${photoWord(category.photos.length).toLocaleUpperCase('pl')}`;
      card.append(shade, title, count);
      card.addEventListener('click', () => { window.location.hash = `kategoria/${encodeURIComponent(category.id)}`; });
      list.append(card);
    });
    gallery.append(list);
  }

  function showPhotos(category, imagesByName) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'category-back';
    back.textContent = '← Wszystkie kategorie';
    back.addEventListener('click', () => { window.location.hash = ''; });
    gallery.replaceChildren(back, makeHeading('PORTFOLIO · KATEGORIA', category.name));
    const photos = category.photos.map(name => imagesByName.get(name)).filter(Boolean);
    if (!photos.length) {
      const empty = document.createElement('p');
      empty.className = 'gallery-empty';
      empty.textContent = 'Ta kategoria nie ma jeszcze zdjęć.';
      gallery.append(empty);
      return;
    }

    const layout = ['masonry', 'grid', 'editorial'].includes(category.layout) ? category.layout : 'masonry';
    const collection = document.createElement('div');
    collection.className = `category-gallery layout-${layout}`;
    photos.forEach(photo => {
      const link = document.createElement('a');
      link.className = 'gallery-photo';
      link.href = photo.original;
      link.dataset.fancybox = `category-${category.id}`;
      const image = document.createElement('img');
      image.src = photo.sources[1]?.src || photo.original;
      image.srcset = photo.sources.map(source => `${source.src} ${source.width}w`).join(', ');
      image.sizes = '(max-width: 600px) 100vw, (max-width: 900px) 50vw, 33vw';
      image.width = photo.width;
      image.height = photo.height;
      image.loading = 'lazy';
      image.alt = alt(photo.name);
      link.append(image);
      collection.append(link);
    });
    gallery.append(collection);
    if (window.Fancybox) window.Fancybox.bind(`[data-fancybox="category-${category.id}"]`, {});
  }

  try {
    const [categoryResponse, galleryResponse] = await Promise.all([
      fetch('categories.json'),
      fetch('dist/gallery/gallery.json')
    ]);
    if (!categoryResponse.ok || !galleryResponse.ok) throw new Error('Nie udało się wczytać danych portfolio.');
    const savedCategories = await categoryResponse.json();
    const manifest = await galleryResponse.json();
    const imagesByName = new Map(manifest.images.map(photo => [photo.name, photo]));
    let categories = Array.isArray(savedCategories) ? savedCategories : [];
    if (!categories.length) {
      categories = [{
        id: 'portfolio',
        name: 'Wszystkie zdjęcia',
        cover: manifest.images[0]?.name || '',
        layout: 'masonry',
        photos: manifest.images.map(photo => photo.name)
      }];
    } else {
      const assigned = new Set(categories.flatMap(category => category.photos));
      const unassigned = manifest.images.filter(photo => !assigned.has(photo.name));
      if (unassigned.length) {
        let id = 'pozostale-fotografie';
        while (categories.some(category => category.id === id)) id += '-1';
        categories.push({
          id,
          name: 'Pozostałe zdjęcia',
          cover: unassigned[0].name,
          layout: 'masonry',
          photos: unassigned.map(photo => photo.name)
        });
      }
    }

    const render = () => {
      const match = window.location.hash.match(/^#kategoria\/(.+)$/);
      let selectedId = null;
      if (match) {
        try { selectedId = decodeURIComponent(match[1]); } catch { selectedId = null; }
      }
      const selected = categories.find(category => category.id === selectedId);
      if (selected) showPhotos(selected, imagesByName);
      else showCategories(categories, imagesByName);
    };

    window.addEventListener('hashchange', render);
    render();
  } catch {
    gallery.replaceChildren();
    const error = document.createElement('p');
    error.className = 'gallery-empty';
    error.textContent = 'Galeria jest przygotowywana. Spróbuj ponownie za chwilę.';
    gallery.append(error);
  } finally {
    ready();
  }
})();
