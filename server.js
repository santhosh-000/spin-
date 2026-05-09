const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();

// Middleware - Handling Base64 PNG images and large JSON payloads
// Increased limit to 50mb to ensure member photos (base64) don't get truncated
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true, parameterLimit: 50000 }));
app.use(cors());

// MongoDB Connection
const MONGO_URI = 'mongodb://santhoshkumarat2004_db_user:wPGdASnfr9e8LeO0@ac-rvm6dn1-shard-00-00.7ul8num.mongodb.net:27017,ac-rvm6dn1-shard-00-01.7ul8num.mongodb.net:27017,ac-rvm6dn1-shard-00-02.7ul8num.mongodb.net:27017/smart_reach?ssl=true&replicaSet=atlas-a5jk9w-shard-0&authSource=admin&retryWrites=true&w=majority';

mongoose.connect(MONGO_URI, {
    serverSelectionTimeoutMS: 10000 
})
.then(() => console.log("MongoDB Connected! ✅"))
.catch(err => console.error("MongoDB Connection Error ❌:", err));

// --- SCHEMAS ---

// 1. User Schema (Contestants)
const UserSchema = new mongoose.Schema({
    name: String,
    mobile: { type: String, unique: true },
    total: { type: Number, default: 0 },
    count: { type: Number, default: 0 },
    spins: [{
        day: Number,
        slot: String,
        winVal: Number, // FIXED: Changed 'val' to 'winVal' to match frontend request
        failed: { type: Boolean, default: false }, 
        timestamp: { type: Date, default: Date.now }
    }]
});
const User = mongoose.model('User', UserSchema);

// 2. Settings Schema
const SettingsSchema = new mongoose.Schema({
    startDate: String,
    endDate: String,
    morning: { start: String, end: String },
    evening: { start: String, end: String }
});
const Settings = mongoose.model('Settings', SettingsSchema);

// 3. Question Schema (BNI Members & Quizzes)
const QuestionSchema = new mongoose.Schema({
    day: Number,
    slot: String,
    members: [{
        name: String,
        image: String, 
        question: String,
        options: [String],
        correctAnswer: String,
        kural: String
    }]
});
const Question = mongoose.model('Question', QuestionSchema);

// --- API ENDPOINTS ---

// A. BULK UPLOAD CONTESTANTS
app.post('/api/bulk-upload', async (req, res) => {
    try {
        const { users } = req.body;
        if (!users || users.length === 0) return res.status(400).json({ error: "No data received" });

        const operations = users.map(user => ({
            updateOne: {
                filter: { mobile: user.mobile },
                update: { $set: { name: user.name } },
                upsert: true
            }
        }));

        await User.bulkWrite(operations);
        res.json({ message: `${users.length} Contestants processed successfully! ✅` });
    } catch (err) {
        console.error("Bulk Upload Error:", err);
        res.status(500).json({ error: "Failed to upload contestants." });
    }
});

// B. QUESTION & BNI MEMBER MANAGEMENT
app.post('/api/questions', async (req, res) => {
    try {
        const { day, slot, members } = req.body;
        await Question.findOneAndUpdate(
            { day: Number(day), slot: slot },
            { members },
            { upsert: true, new: true }
        );
        res.json({ message: "Quiz data saved successfully!" });
    } catch (err) {
        console.error("Save Questions Error:", err);
        res.status(500).json({ error: "Failed to save quiz data." });
    }
});

app.get('/api/questions/:day/:slot', async (req, res) => {
    try {
        const data = await Question.findOne({ 
            day: Number(req.params.day), 
            slot: req.params.slot 
        });
        res.json(data || { members: [] });
    } catch (err) {
        res.status(500).json({ error: "Failed to fetch quiz data." });
    }
});

// C. LOGIN
app.post('/api/login', async (req, res) => {
    try {
        const { mobile } = req.body;
        let user = await User.findOne({ mobile });
        if (!user) return res.status(404).json({ error: "Mobile number not registered." });
        res.json(user);
    } catch (err) {
        res.status(500).json({ error: "Login failed." });
    }
});

// D. SPIN / ACTIVITY DATA SUBMISSION
app.post('/api/spin', async (req, res) => {
    try {
        const { mobile, winVal, day, slot, failed } = req.body;
        const user = await User.findOne({ mobile });
        
        if (user) {
            // Check if user already played this slot to prevent double entries
            const alreadyPlayed = user.spins.some(s => s.day == day && s.slot == slot);
            if (alreadyPlayed) return res.status(400).json({ error: "Already played this session." });

            // Update user stats
            user.total += Number(winVal);
            user.count += 1;
            
            // Push activity record using the winVal field
            user.spins.push({ 
                day: Number(day), 
                slot, 
                winVal: Number(winVal), 
                failed: failed || false 
            });
            
            await user.save();
            res.json({ message: "Activity recorded!", total: user.total });
        } else {
            res.status(404).json({ error: "User not found." });
        }
    } catch (err) {
        console.error("Spin Logic Error:", err);
        res.status(500).json({ error: "Failed to process activity." });
    }
});

// E. ADMIN DASHBOARD DATA
app.get('/api/users', async (req, res) => {
    try {
        const users = await User.find().sort({ name: 1 });
        res.json(users);
    } catch (err) {
        res.status(500).json({ error: "Fetch error" });
    }
});

// F. GLOBAL SETTINGS
app.get('/api/settings', async (req, res) => {
    try {
        let s = await Settings.findOne();
        if (!s) {
            // Default settings if none exist
            // Using Asia/Kolkata timezone friendly date format
            const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); 
            s = { 
                startDate: today, 
                endDate: today,
                morning: {start:"09:00", end:"12:00"}, 
                evening: {start:"18:00", end:"21:00"} 
            };
        }
        res.json(s);
    } catch (err) {
        res.status(500).json({ error: "Settings fetch error" });
    }
});

app.post('/api/settings', async (req, res) => {
    try {
        await Settings.findOneAndUpdate({}, req.body, { upsert: true });
        res.json({ message: "Settings updated!" });
    } catch (err) {
        res.status(500).json({ error: "Settings update failed" });
    }
});

// --- SERVER START ---
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`🚀 Smart Reach Backend Live on Port ${PORT}`);
});