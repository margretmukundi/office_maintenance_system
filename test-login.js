const bcrypt = require('bcryptjs');

// Test password
const password = 'Admin@1234';

// The hash you're using in the database
const hash = '$2b$12$...'; // PASTE YOUR HASH HERE

bcrypt.compare(password, hash).then(match => {
  console.log('Password matches hash:', match);
}).catch(err => {
  console.log('Error:', err.message);
});