const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);

// Initialize Socket.io with CORS to allow your frontend to talk to it
const io = new Server(server, {
    cors: {
        origin: "*", 
        methods: ["GET", "POST"]
    }
});

// A simple object to keep track of active lobbies and their passwords
const rooms = {};

io.on('connection', (socket) => {
    console.log(`Player connected: ${socket.id}`);

    // --- 1. LOBBY CREATION & JOINING ---
    socket.on('create_room', (data) => {
        // Generate a random 5-character room ID
        const roomId = Math.random().toString(36).substring(2, 7).toUpperCase();
        
        rooms[roomId] = {
            host: socket.id,
            serverName: data.serverName,
            password: data.password
        };

        socket.join(roomId);
        socket.emit('room_created', { roomId: roomId });
        console.log(`Room created: ${roomId} by ${socket.id}`);
    });

    socket.on('join_room', (data) => {
        const room = rooms[data.roomId];

        if (room) {
            if (room.password === data.password) {
                socket.join(data.roomId);
                socket.emit('room_joined', { roomId: data.roomId, serverName: room.serverName });
                console.log(`Player ${socket.id} joined room ${data.roomId}`);
                
                // Tell the host to send the current game state to the new player
                socket.to(room.host).emit('request_world_state');
            } else {
                socket.emit('join_error', 'Incorrect password.');
            }
        } else {
            socket.emit('join_error', 'Room does not exist.');
        }
    });

    // --- 2. GAME SYNCING (The Switchboard) ---
    // When one player moves a snowball or prop, broadcast it to the room
    socket.on('sync_object', (data) => {
        socket.to(data.roomId).emit('sync_object', data);
    });

    // When a snowball gets absorbed or destroyed
    socket.on('remove_ball', (data) => {
        socket.to(data.roomId).emit('remove_ball', data);
    });

    // --- 3. MINI-GAME LOGIC ---
    socket.on('start_game', (data) => {
        io.to(data.roomId).emit('start_game', data);
        console.log(`Room ${data.roomId} started mode: ${data.mode}`);
    });

    socket.on('race_won', (data) => {
        io.to(data.roomId).emit('race_won', data);
    });

    socket.on('return_to_lobby', (data) => {
        io.to(data.roomId).emit('reset_lobby');
    });

    // --- 4. DISCONNECTION ---
    // 'disconnecting' still knows which rooms the player was in
    socket.on('disconnecting', () => {
        for (const roomId of socket.rooms) {
            if (roomId === socket.id) continue;
            socket.to(roomId).emit('player_left', socket.id);
            if (rooms[roomId] && rooms[roomId].host === socket.id) delete rooms[roomId];
        }
    });

    socket.on('disconnect', () => {
        console.log(`Player disconnected: ${socket.id}`);
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});