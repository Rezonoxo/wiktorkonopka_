let state;
let searchValue = '';
let editingId = null;
const $ = selector => document.querySelector(selector);
const layoutNames = { masonry: 'Swobodny', grid: 'Siatka', editorial: 'Redakcyjny' };
const note = text => { $('#notice').textContent = text; };
const photoWord = count => count === 1 ? 'zdjęcie' : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? 'zdjęcia' : 'zdjęć';

async function request(url, options) {
  const response = await fetch(url, options);
  const body = response.status === 204 ? null : await response.json();
  if (!response.ok) throw Error(body?.error || 'Nie udało się wykonać operacji.');
  return body;
}

function render() {
  if (!state) return;
  renderPhotos();
  renderCategories();
  $('#photo-count').textContent = state.photos.length;
  $('#category-count').textContent = state.categories.length;
}

function renderPhotos() {
  const holder = $('#photos');
  holder.replaceChildren();
  const total = state.photos.length;
  const lastTwo = total % 100;
  const unit = total === 1 ? 'zdjęcie' : total % 10 >= 2 && total % 10 <= 4 && (lastTwo < 12 || lastTwo > 14) ? 'zdjęcia' : 'zdjęć';
  $('#photo-total-label').textContent = `${total} ${unit}`;
  const searchActive = searchValue.length > 0;
  const visible = state.photos.filter(photo => photo.name.toLocaleLowerCase('pl').includes(searchValue));
  if (!visible.length) {
    const empty = document.createElement('p');
    empty.className = 'gallery-empty';
    empty.setAttribute('role', 'status');
    empty.textContent = searchActive ? 'Nie znaleziono zdjęć pasujących do wyszukiwania.' : 'Nie ma jeszcze zdjęć. Dodaj pierwsze powyżej.';
    holder.append(empty);
  }
  const positions = new Map(state.photos.map((photo, index) => [photo.name, index]));
  $('#order-tip').hidden = !searchActive;
  visible.forEach(photo => {
    const realIndex = positions.get(photo.name);
    const item = document.createElement('article');
    item.className = 'photo';
    const image = document.createElement('img');
    image.src = photo.thumbnail || photo.url;
    image.alt = photo.name;
    image.loading = 'lazy';
    const title = document.createElement('p');
    title.className = 'photo-name';
    title.textContent = photo.name;
    const actions = document.createElement('div');
    actions.className = 'photo-actions';
    const rename = makeButton('rename', '✎', `Zmień nazwę: ${photo.name}`);
    rename.onclick = () => renamePhoto(photo.name).catch(error => note(error.message));
    actions.append(rename);
    const order = document.createElement('div');
    order.className = 'move-actions';
    const up = makeButton('move up', '↑', `Przesuń w górę: ${photo.name}`);
    up.disabled = searchActive || realIndex === 0;
    up.onclick = () => movePhoto(photo.name, 'up');
    const down = makeButton('move down', '↓', `Przesuń w dół: ${photo.name}`);
    down.disabled = searchActive || realIndex === state.photos.length - 1;
    down.onclick = () => movePhoto(photo.name, 'down');
    order.append(up, down);
    actions.append(order);
    const remove = makeButton('delete', '×', `Usuń ${photo.name}`);
    remove.onclick = () => deletePhoto(photo.name).catch(error => note(error.message));
    actions.append(remove);
    item.append(image, title, actions);
    holder.append(item);
  });
}

function makeButton(className, text, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = text;
  button.title = label;
  button.setAttribute('aria-label', label);
  return button;
}

function renderCategories() {
  const holder = $('#categories');
  holder.replaceChildren();
  if (!state.categories.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'Nie masz jeszcze kategorii. Utwórz pierwszą kolekcję, wybierz zdjęcie w tle i przypisz do niej fotografie.';
    holder.append(empty);
  }
  state.categories.forEach(category => {
    const card = document.createElement('article');
    card.className = 'category-card';
    const imageArea = document.createElement('div');
    imageArea.className = 'category-image';
    const cover = state.photos.find(photo => photo.name === category.cover);
    if (cover) {
      const image = document.createElement('img');
      image.src = cover.thumbnail || cover.url;
      image.alt = '';
      image.loading = 'lazy';
      imageArea.append(image);
    }
    const title = document.createElement('h3');
    title.textContent = category.name;
    imageArea.append(title);
    const details = document.createElement('div');
    details.className = 'category-info';
    const description = document.createElement('p');
    const count = category.photos.length;
    description.textContent = `${count} ${photoWord(count)} · ${layoutNames[category.layout] || 'Galeria'}`;
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.textContent = 'Edytuj';
    edit.setAttribute('aria-label', `Edytuj kategorię ${category.name}`);
    edit.onclick = () => openEditor(category);
    details.append(description, edit);
    card.append(imageArea, details);
    holder.append(card);
  });
}

function renderPhotoPicker(selected = []) {
  const holder = $('#category-photos');
  holder.replaceChildren();
  if (!state.photos.length) {
    const empty = document.createElement('p');
    empty.className = 'photo-picker-empty';
    empty.textContent = 'Najpierw dodaj zdjęcia do biblioteki — potem możesz przypisać je do kategorii.';
    holder.append(empty);
    updateSelectedCount();
    return;
  }
  state.photos.forEach(photo => {
    const label = document.createElement('label');
    label.className = 'photo-choice';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'category-photo';
    checkbox.value = photo.name;
    checkbox.checked = selected.includes(photo.name);
    checkbox.onchange = updateSelectedCount;
    const image = document.createElement('img');
    image.src = photo.thumbnail || photo.url;
    image.alt = '';
    image.loading = 'lazy';
    const name = document.createElement('span');
    name.textContent = photo.name;
    label.append(checkbox, image, name);
    holder.append(label);
  });
  updateSelectedCount();
}

function populateCoverSelect(selected = '') {
  const select = $('#category-cover');
  select.replaceChildren();
  const empty = document.createElement('option');
  empty.value = '';
  empty.textContent = 'Wybierz zdjęcie (opcjonalnie)';
  select.append(empty);
  state.photos.forEach(photo => {
    const option = document.createElement('option');
    option.value = photo.name;
    option.textContent = photo.name;
    option.selected = photo.name === selected;
    select.append(option);
  });
  updateCoverPreview();
}

function updateCoverPreview() {
  const preview = $('#cover-preview');
  const photo = state.photos.find(item => item.name === $('#category-cover').value);
  preview.classList.toggle('has-image', Boolean(photo));
  preview.style.backgroundImage = photo ? `linear-gradient(#11120f45,#11120f45), url("${photo.url}")` : '';
  preview.replaceChildren();
  const label = document.createElement('span');
  label.textContent = photo ? photo.name : 'Podgląd tła kategorii';
  preview.append(label);
}

function updateSelectedCount() {
  const count = $('#category-photos').querySelectorAll('input:checked').length;
  $('#selected-count').textContent = count === 1 ? '1 zdjęcie' : `${count} zdjęć`;
}

function openEditor(category = null) {
  editingId = category?.id || null;
  $('#category-form').hidden = false;
  $('#editor-title').textContent = category ? 'Edytuj kategorię' : 'Nowa kategoria';
  $('#category-name').value = category?.name || '';
  $('#delete-category').hidden = !category;
  $('#editor-error').textContent = '';
  populateCoverSelect(category?.cover || '');
  const layout = category?.layout || 'masonry';
  const selectedLayout = document.querySelector(`input[name="layout"][value="${layout}"]`);
  if (selectedLayout) selectedLayout.checked = true;
  renderPhotoPicker(category?.photos || []);
  $('#category-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('#category-name').focus({ preventScroll: true });
}

function closeEditor() {
  $('#category-form').hidden = true;
  $('#category-form').reset();
  $('#editor-error').textContent = '';
  editingId = null;
}

function createCategoryId(name) {
  const base = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'kategoria';
  let id = base;
  let suffix = 2;
  while (state.categories.some(category => category.id === id)) id = `${base}-${suffix++}`;
  return id;
}

async function saveCategories(categories) {
  const result = await request('/api/categories', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ categories })
  });
  state.categories = result.categories;
  render();
}

async function load() {
  state = await request('/api/state');
  if (!Array.isArray(state.categories)) state.categories = [];
  render();
}

async function movePhoto(name, direction) {
  try {
    await request('/api/photo/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, direction }) });
    await load();
  } catch (error) { note(error.message); }
}

async function deletePhoto(name) {
  if (!confirm(`Przenieść „${name}” do kosza? Zdjęcie zostanie też usunięte z przypisanych kategorii.`)) return;
  await request(`/api/photo/${encodeURIComponent(name)}`, { method: 'DELETE' });
  note(`Przeniesiono ${name} do kosza.`);
  await load();
}

async function renamePhoto(name) {
  const extension = name.slice(name.lastIndexOf('.'));
  const current = name.slice(0, -extension.length);
  const requested = prompt('Nowa nazwa zdjęcia (bez rozszerzenia):', current);
  if (requested === null || !requested.trim() || requested.trim() === current) return;
  const result = await request(`/api/photo/${encodeURIComponent(name)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: requested.trim() })
  });
  note(`Zmieniono nazwę na ${result.name}.`);
  await load();
}

async function upload(files) {
  if (!files.length) return;
  note('Przesyłanie zdjęć i przygotowywanie miniatur…');
  try {
    const form = new FormData();
    [...files].forEach(file => form.append('files', file, file.name));
    const result = await request('/api/upload', { method: 'POST', body: form });
    note(`Dodano ${result.added.length} zdjęć${result.rejected.length ? `; pominięto: ${result.rejected.join(', ')}` : ''}.`);
    await load();
  } catch (error) { note(error.message); }
  finally { $('#files').value = ''; }
}

$('#new-category').onclick = () => openEditor();
$('#close-editor').onclick = closeEditor;
$('#cancel-editor').onclick = closeEditor;
$('#category-cover').onchange = updateCoverPreview;
$('#category-name').oninput = () => { $('#editor-error').textContent = ''; };
$('#category-form').onsubmit = async event => {
  event.preventDefault();
  const name = $('#category-name').value.trim();
  const id = editingId || createCategoryId(name);
  const category = {
    id,
    name,
    cover: $('#category-cover').value,
    layout: document.querySelector('input[name="layout"]:checked').value,
    photos: [...$('#category-photos').querySelectorAll('input:checked')].map(input => input.value)
  };
  const categories = editingId
    ? state.categories.map(item => item.id === editingId ? category : item)
    : [...state.categories, category];
  try {
    await saveCategories(categories);
    note(`Zapisano kategorię „${name}”.`);
    closeEditor();
  } catch (error) {
    $('#editor-error').textContent = error.message;
  }
};

$('#delete-category').onclick = async () => {
  const category = state.categories.find(item => item.id === editingId);
  if (!category || !confirm(`Usunąć kategorię „${category.name}”? Zdjęcia pozostaną w bibliotece.`)) return;
  try {
    await saveCategories(state.categories.filter(item => item.id !== editingId));
    note(`Usunięto kategorię „${category.name}”.`);
    closeEditor();
  } catch (error) { $('#editor-error').textContent = error.message; }
};

const zone = $('#dropzone');
['dragenter', 'dragover'].forEach(type => zone.addEventListener(type, event => { event.preventDefault(); zone.classList.add('drag'); }));
['dragleave', 'drop'].forEach(type => zone.addEventListener(type, event => { event.preventDefault(); zone.classList.remove('drag'); }));
zone.ondrop = event => upload(event.dataTransfer.files);
$('#files').onchange = event => upload(event.target.files);
$('#photo-search').oninput = event => {
  searchValue = event.target.value.trim().toLocaleLowerCase('pl');
  renderPhotos();
};

load().catch(error => {
  note(error.message);
  $('#categories').innerHTML = '<p class="empty-state">Nie udało się połączyć z panelem. Zamknij tę kartę i uruchom go ponownie.</p>';
  $('#photos').innerHTML = '<p class="gallery-empty">Nie udało się wczytać biblioteki zdjęć.</p>';
});
