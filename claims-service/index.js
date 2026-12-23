import 'dotenv/config';
import mongoose from 'mongoose';
import {createApp} from './server.js';

const PORT = process.env.PORT || 3002;

const connectDB = async () => {
  const {MONGO_URI} = process.env;
  if (!MONGO_URI) {
    console.error('MONGO_URI is not defined in environment variables');
    process.exit(1);
  }
  try {
    await mongoose.connect(MONGO_URI);
    console.log('Connected to MongoDB');
  } catch (err) {
    console.error('Failed to connect to MongoDB', err);
    process.exit(1);
  }
};

await connectDB();

createApp().listen(PORT, () => {
  console.log(`Claims service running on port ${PORT}`);
});
