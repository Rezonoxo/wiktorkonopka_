const fs = require('fs');
try {
	const { layout } = JSON.parse(fs.readFileSync('gallery.config.json', 'utf8'));
	if (!layout || !['desktopColumns', 'tabletColumns', 'mobileColumns', 'gap'].every(key => Number.isFinite(layout[key]))) {
		throw new Error('Brakuje prawidłowych ustawień układu galerii.');
	}
	const allowedPhotos = new Set(fs.readdirSync('photos').filter(name => /\.(jpe?g|png|webp)$/i.test(name)));
	const categories = JSON.parse(fs.readFileSync('categories.json', 'utf8'));
	if (!Array.isArray(categories)) throw new Error('Plik categories.json musi zawierać listę kategorii.');
	const identifiers = new Set();
	for (const category of categories) {
		if (!category || typeof category !== 'object' ||
			typeof category.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,49}$/.test(category.id) ||
			typeof category.name !== 'string' || !category.name.trim() || category.name.length > 80 ||
			!['masonry', 'grid', 'editorial'].includes(category.layout) ||
			typeof category.cover !== 'string' || !Array.isArray(category.photos)) {
			throw new Error('Dane kategorii są nieprawidłowe.');
		}
		if (identifiers.has(category.id)) throw new Error(`Powtórzony identyfikator kategorii: ${category.id}`);
		identifiers.add(category.id);
		if (category.cover && !allowedPhotos.has(category.cover)) throw new Error(`Brak zdjęcia tła kategorii: ${category.cover}`);
		if (category.photos.some(name => typeof name !== 'string' || !allowedPhotos.has(name))) {
			throw new Error(`Kategoria „${category.name}” odwołuje się do brakującego zdjęcia.`);
		}
	}
	console.log(`Konfiguracja jest poprawna. Kategorie: ${categories.length}.`);
} catch (error) {
	console.error(`Nieprawidłowa konfiguracja: ${error.message}`);
	process.exit(1);
}
