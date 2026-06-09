// seed.js — creates a demo course with 4 videos (first one free).
// Run once:  npm run seed
const db = require('./db');

db.prepare('DELETE FROM videos').run();
db.prepare('DELETE FROM courses').run();
db.prepare('DELETE FROM purchases').run();

const course = db
  .prepare('INSERT INTO courses (title, description, price) VALUES (?,?,?)')
  .run(
    'Complete Web Development Bootcamp',
    'Learn to build full-stack web apps from scratch. First lesson is free!',
    49900 // ₹499.00 (price is in paise). Change to cents for USD.
  );
const courseId = course.lastInsertRowid;

// Put matching .mp4 files in the /videos folder with these exact names.
const videos = [
  { title: '1. Introduction (Free)',        filename: 'lesson1.mp4', is_free: 1 },
  { title: '2. HTML & CSS Basics',          filename: 'lesson2.mp4', is_free: 0 },
  { title: '3. JavaScript Fundamentals',    filename: 'lesson3.mp4', is_free: 0 },
  { title: '4. Building the Backend',       filename: 'lesson4.mp4', is_free: 0 },
];

const insert = db.prepare(
  'INSERT INTO videos (course_id, title, filename, position, is_free) VALUES (?,?,?,?,?)'
);
videos.forEach((v, i) => insert.run(courseId, v.title, v.filename, i + 1, v.is_free));

console.log(`Seeded course #${courseId} with ${videos.length} videos.`);
console.log('Now drop lesson1.mp4 … lesson4.mp4 into the /videos folder.');
