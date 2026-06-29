# AI POS Agent for WhatsApp and Telegram

This project introduces an **AI-powered Point-of-Sale (POS) Agent** designed to democratize business management tools for small-scale entrepreneurs[cite: 1, 2].

## The Problem
Small local businesses (grocery stores, stationery shops, etc.) often lack efficient management tools due to:
- High hardware and software licensing costs.
- Steep learning curves for complex platforms.
- Reliance on error-prone manual processes, such as pen and paper.

## The Solution
A smart assistant integrated into popular messaging apps (WhatsApp/Telegram) that allows users to manage sales, inventory, and finances using natural language, effectively removing technological barriers[cite: 1, 2].

## Technical Architecture
The system employs a modular architecture:
- **Backend:** Node.js + Express for efficient asynchronous request handling[cite: 1].
- **Data Persistence:** A lightweight, transparent JSON-based database (`productos.json`, `ventas.json`)[cite: 1].
- **Security:** PIN-based validation logic (`verifyAdminPin`) to secure administrative actions[cite: 1].
- **Processing:** Natural language normalization via `cleanString` to interpret user commands accurately[cite: 1].

### Architecture Diagram
![Architecture](arquitectura.png) 
*(Ensure you upload your architecture diagram to the repository and name it 'arquitectura.png')*

## Key Features
- **Intuitive Conversational Interface:** Mimics a standard chat experience for rapid user adoption[cite: 1].
- **Real-Time Inventory Management:** Sales automatically deduct units from the inventory[cite: 1].
- **Automated Financial Reports:** Generates revenue metrics and Top-3 product rankings via the "financial summary" command[cite: 1].
- **Proactive Stock Alerts:** Notifies users of low stock levels to prevent shortages[cite: 1].

## Configuration Instructions
1. **Prerequisites:** Ensure [Node.js](https://nodejs.org/) is installed on your system[cite: 1].
2. **Clone the repository:** `git clone https://github.com/sebasgc06/pos-agente-ia-kaggle.git`[cite: 1].
3. **Install dependencies:** Run `npm install` in the root folder[cite: 1].
4. **Run the application:** Start the server with `node server.js`[cite: 1].
5. **Access:** Open `http://localhost:3000` in your browser[cite: 1].

## Demonstration
[Insert link to your YouTube video here][cite: 1].
