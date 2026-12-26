# 🎵 Endless Chord - An Immersive Audio-Visual Streaming Experience

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
![React](https://img.shields.io/badge/React-18.2-blue)
![Node.js](https://img.shields.io/badge/Node.js-22-green)

**Endless Chord** provides an immersive, TV-style audio-visual streaming experience. This modern web application offers a continuous, endless stream of curated music channels, powered by YouTube and enhanced with intelligent, AI-driven recommendations. Dive into a seamless world of music and video discovery, presented through a sleek and intuitive interface designed for non-stop, ad-free enjoyment across all your devices.

---

## ✨ Core Features

| Feature | Description |
| :--- | :--- |
| 🎬 **Seamless Channel Streaming** | Effortlessly switch between curated, genre-based channels like "Hindi Hits" and "English Pop". Experience a continuous audio-visual stream, with a visually rich, full-screen interface. |
| 🚫 **Completely Ad-Free** | Your immersion is paramount. Enjoy an uninterrupted, zero-advertisement experience from start to finish. |
| 💻 **Multi-Platform Experience** | Designed for every screen. Enjoy a fully responsive interface, whether on a desktop browser, mobile device, or a big screen like a Smart TV or Amazon Fire TV. |
| 🔁 **Uninterrupted Playback** | Your personal soundtrack never stops. Tracks flow seamlessly one after another, with intuitive controls to skip or revisit songs. |
| 🎚 **Elegant & Adaptive Controls** | A minimalist UI that stays out of your way. Controls for playback, volume, and progress intelligently appear when needed and fade away to keep the focus on the content. |
| 🔍 **Universal Smart Search** | Search by track, artist, movie, album, spelling variant, or natural-language intent. Gemini expands the query for database search and supplies fresh candidates when available. |
| 🤖 **AI-Powered Discovery** | Gemini-backed discovery adds fresh tracks while global completion, skip, recency, and favorite signals rank the queue. |
| ❤️ **Personalized Favorites** | Found a gem? Save it to your personal collection with a single click. Registered users can build a library of their most-loved tracks for easy access. |
| 🔐 **Seamless Authentication** | A secure and flexible login system. Choose to sign up, log in, or continue as a guest to explore the platform's core features. |
| 🎵 **Song Card** | Enjoy a beautifully framed, clickable song card showcasing the current track’s title, album, artist, composer, release year, and genre, with gentle previews of the tunes coming up. |

---

## 🚀 Getting Started

### Prerequisites

Before you begin, ensure you have the following installed and configured:

-   **Node.js**: Version 20.19 or higher, or 22.12 or higher
-   **MongoDB Atlas**: A free or paid account
-   **Google API keys**: Enable the Gemini API for recommendations and YouTube Data API v3 for video lookup

### Local Environment Setup

1.  **Clone the Repository**
    ```bash
    git clone [https://github.com/yourusername/EndlessChord.git](https://github.com/yourusername/EndlessChord.git)
    cd EndlessChord
    ```

2.  **Backend Configuration**
    Navigate to the backend directory and install dependencies.
    ```bash
    cd backend
    npm install
    ```
    Create a `.env` file in the `backend` directory and populate it with your credentials:
    ```env
    MONGODB_URI=mongodb+srv://<username>:<password>@cluster0.hbj43yw.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0
    JWT_SECRET=your_super_secret_jwt_key
    JWT_EXPIRES_IN=90d
    GOOGLE_GENAI_API_KEY=your_gemini_api_key
    YOUTUBE_API_KEY=your_youtube_data_api_key
    YOUTUBE_OFFICIAL_CHANNEL_IDS=
    LOG_LEVEL="info"
    ```
    Now, start the backend server:
    ```bash
    npm run dev
    ```

3.  **Frontend Configuration**
    In a new terminal, navigate to the frontend directory.
    ```bash
    cd ../frontend
    npm install
    npm run dev
    ```

4.  **Launch the App**
    Open your browser and navigate to `http://localhost:3000` to see Endless Chord in action!

    ### Project structure

    - `backend/api/` defines HTTP routes; `backend/helpers/` contains database operations; `backend/utils/` contains shared recommendation, authentication, and response logic.
    - `frontend/src/components/` contains UI; `frontend/src/hooks/` coordinates app behavior; `frontend/src/services/` owns API requests.
    - Run backend checks with `cd backend && npm test`; build the frontend with `cd frontend && npm run build`.

---

## 📱 Build for Android (Optional)

Endless Chord can be compiled into a native Android APK for a dedicated mobile experience.

### Prerequisites for Android Build

-   **Android Studio**: Ensure you have Android Studio and the Android SDK properly installed and configured.
-   **Capacitor**: The project is already set up with Capacitor.

### Build Steps

1.  **Build the React App**
    From the `frontend` directory, create a production build in `dist` (the Capacitor web directory).
    ```bash
    # Make sure you are in the 'frontend' directory
    npm run build
    ```

2.  **Copy Assets to Native Project**
    Use the Capacitor CLI to sync the web assets and native plugins into your Android project.
    ```bash
    npx cap sync android
    ```

3.  **Build the APK**
    Navigate to the `android` directory and use Gradle to assemble the debug APK.
    ```bash
    cd android
    ./gradlew assembleDebug
    ```

4.  **Locate the APK**
    Once the build is complete, you can find your APK file in the following location:
    `android/app/build/outputs/apk/debug/app-debug.apk`

---

## 🔌 AI Song Discovery API

Fetch a new set of AI-generated recommendations for a channel without selecting tracks first from MongoDB:

```bash
curl.exe -X POST "http://localhost:5000/api/songs/ai/687254816f34c4a9000e6316" ^
  -H "Content-Type: application/json" ^
  -H "X-Guest-Mode: true" ^
  --data-binary "{\"count\":1,\"excludeIds\":[]}"
```

`channelId` is the MongoDB channel ID. `count` is the number of songs to return (integer from 1 to 50; defaults to 20). Gemini returns song candidates only; the backend resolves them through YouTube Data API v3, skips videos that cannot be embedded, and stores YouTube video metadata. AI-provided song details are retained only when YouTube does not expose them. Search requests consume YouTube API quota. The backend makes one Gemini request for the requested count plus a fixed two-track buffer and does not retry or switch models. `excludeIds` is an optional array of YouTube video IDs filtered after lookup.

Search returns up to 10 songs. If database and Gemini results leave slots unfilled, it queries YouTube Data API v3 with the original search text plus `songs`. Results must be public, embeddable, and non-Short. Videos from approved channel IDs or YouTube-generated `Artist - Topic` channels are accepted; other channels must have at least 1,000,000 views. Add comma-separated channel IDs to `YOUTUBE_OFFICIAL_CHANNEL_IDS` for verified labels and renowned artists. The Data API does not expose channel verification badges, so the view-count threshold is a popularity heuristic, not proof of verification.

The AI-only endpoint is stateless. To avoid repeating tracks across requests, pass the previously returned or queued video IDs in `excludeIds`; an empty list permits repeats. YouTube video resolution uses the same channel and view-count policy as search.

PowerShell:

```powershell
$body = @{
  count = 1
  excludeIds = @()
} | ConvertTo-Json

Invoke-RestMethod `
  -Uri "http://localhost:5000/api/songs/ai/687254816f34c4a9000e6316" `
  -Method Post `
  -ContentType "application/json" `
  -Headers @{ "X-Guest-Mode" = "true" } `
  -Body $body
```

The endpoint uses `gemini-3.5-flash-lite` only, with no model fallback or retry. Configure `GOOGLE_GENAI_API_KEY` for Gemini, `YOUTUBE_API_KEY` for YouTube Data API v3, and `YOUTUBE_OFFICIAL_CHANNEL_IDS` for comma-separated approved channel IDs in the backend environment. If `YOUTUBE_API_KEY` is unset, the backend temporarily falls back to `GOOGLE_GENAI_API_KEY`.

Before deploying the unique `videoId` index, stop the backend, back up the database, and run `npm run migrate:song-video-ids -- --apply` from `backend`. Running the command without `--apply` only reports existing duplicates.

---

## 🛠 Technology Stack

| Category | Technology |
| :--- | :--- |
| **Frontend** | React 18, Vite, Tailwind CSS |
| **Backend** | Node.js, Express.js |
| **Database** | MongoDB Atlas |
| **Services** | JWT Authentication, Google Gemini API, YouTube Data API v3 |
| **Mobile** | Capacitor |

---

## 📖 Usage Guide

### Basic Controls
-   **Browse Channels**: Click on any channel card on the home screen to start streaming.
-   **Search Music**: Just type any artist, composer, album, or song title into the search bar and click the magnifying-glass icon in the top-right to instantly find and play your music.
-   **Fullscreen Mode**: Use the dedicated fullscreen button for an immersive view.
-   **Skip Tracks**: Use the on-screen previous/next buttons or your keyboard's 'q' and 'e' buttons to navigate the playlist.
-   **Forward / Backward**: Use the on-screen "+5" and "-5" buttons or your keyboard's arrow keys to move forward or backward within a song.
-   **Captions**: Use the on-screen captions button to toggle on/off captions.

### User Features
-   **Authentication**: Sign up or log in using email/password to access all features. You can also `Continue as a guest` for limited features.
-   **Favorites**: While a track is playing, click the ♡ icon to add it to your personal collection. Access your saved favorites from the user menu.
-   **AI Recommendations**: Discover AI-suggested tracks when a channel’s database queue needs more songs. Replay ranking uses global completion, skip, favorite, and recency signals rather than personal listening history.
-   **Song Card**: View an elegantly framed card displaying the current track’s title, album, artist, composer, release year, and genre, with subtle previews of what's coming next and later.

---

## 🌐 Deployment

-   **Frontend**: Vite builds the static site to `frontend/dist`; the Vercel configuration publishes this output.
-   **Backend**: Can be deployed on platforms like Vercel.
-   **Vercel environment variables**: In the project serving the backend, add `YOUTUBE_API_KEY` and `YOUTUBE_OFFICIAL_CHANNEL_IDS` under **Settings → Environment Variables** for the required environments, then redeploy. Keep `GOOGLE_GENAI_API_KEY` configured for Gemini. `YOUTUBE_OFFICIAL_CHANNEL_IDS` is a comma-separated list of manually approved channel IDs.
-   **Database**: Utilizes a MongoDB Atlas Cluster for a scalable and reliable database solution.

---

## 🤝 Contributing

Contributions are what make the open-source community such an amazing place to learn, inspire, and create. Any contributions you make are **greatly appreciated**.

1.  **Fork the Project**
2.  **Create your Feature Branch**
    ```bash
    git checkout -b feature/AmazingFeature
    ```
3.  **Commit your Changes**
    ```bash
    git commit -m 'Add some AmazingFeature'
    ```
4.  **Push to the Branch**
    ```bash
    git push origin feature/AmazingFeature
    ```
5.  **Open a Pull Request**

---

## 📄 License

Distributed under the MIT License. See `LICENSE` for more information.
