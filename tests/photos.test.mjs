// AI CODE START
import assert from 'node:assert/strict';
import test from 'node:test';
import { landscapes, portraits, photoPages, extraPhotos, settings } from '../js/photos.js';

const galleryPhotos = [...landscapes, ...portraits];
const galleryIds = galleryPhotos.map(([id]) => id.replace(/^photo-/, ''));
const pageIds = Object.keys(photoPages);
const extraIds = Object.keys(extraPhotos);
const unsplashIds = Object.values(photoPages).map(([id]) => id);
const present = value => typeof value === 'string' && value.trim().length > 0;
const duplicates = values => [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];

test('gallery photos have descriptions and matching page metadata', () => {
    for (const [id, description] of galleryPhotos) {
        assert.ok(present(id), `missing gallery photo ID: ${id}`);
        assert.ok(present(description), `missing description for ${id}`);
        assert.ok(photoPages[id.replace(/^photo-/, '')], `missing page metadata for ${id}`);
    }
});

test('photo pages and extra photos reference each other', () => {
    for (const id of pageIds) {
        const entry = photoPages[id];
        assert.ok(galleryIds.includes(id) || extraIds.includes(id), `unreferenced photo page: ${id}`);
        assert.ok(Array.isArray(entry) && present(entry[0]), `missing Unsplash ID for ${id}`);
    }
    for (const id of extraIds) {
        assert.ok(pageIds.includes(id), `extra photo has no page metadata: ${id}`);
        assert.ok(present(extraPhotos[id]), `missing description for ${id}`);
    }
});

test('settings reference known photos and are non-empty', () => {
    for (const [id, value] of Object.entries(settings)) {
        assert.ok(unsplashIds.includes(id), `settings reference unknown photo: ${id}`);
        assert.ok(present(value), `missing settings for ${id}`);
    }
});

test('photo and Unsplash IDs are unique', () => {
    assert.deepEqual(duplicates([...galleryIds, ...extraIds]), []);
    assert.deepEqual(duplicates(unsplashIds), []);
});
// AI CODE END
