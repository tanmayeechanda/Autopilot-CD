/**
 * Items CRUD routes (in-memory storage).
 *
 * GET    /api/items      -> list all items
 * GET    /api/items/:id  -> get one item
 * POST   /api/items      -> create an item  (body: { "name": "..." })
 * DELETE /api/items/:id  -> delete an item
 *
 * Data lives in an in-memory array, so it resets on restart and is NOT shared
 * between replicas. That is fine for a demo; a real app would use a database.
 */
const express = require('express');

const router = express.Router();

// In-memory "database".
let items = [];
let nextId = 1;

// List all items.
router.get('/', (_req, res) => {
  res.json(items);
});

// Get a single item by id.
router.get('/:id', (req, res) => {
  const item = items.find((i) => i.id === Number(req.params.id));
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }
  res.json(item);
});

// Create a new item. "name" is required and must be a non-empty string.
router.post('/', (req, res) => {
  const { name } = req.body || {};
  if (typeof name !== 'string' || name.trim() === '') {
    return res.status(400).json({ error: '"name" is required and must be a non-empty string' });
  }

  const item = { id: nextId++, name: name.trim(), createdAt: new Date().toISOString() };
  items.push(item);
  res.status(201).json(item);
});

// Delete an item by id.
router.delete('/:id', (req, res) => {
  const index = items.findIndex((i) => i.id === Number(req.params.id));
  if (index === -1) {
    return res.status(404).json({ error: 'Item not found' });
  }
  const [deleted] = items.splice(index, 1);
  res.json(deleted);
});

// Test helper: clears the store so each test starts from a known state.
router.reset = () => {
  items = [];
  nextId = 1;
};

module.exports = router;
