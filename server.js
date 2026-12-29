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

    // A player whose connection dropped comes back to the same room
    socket.on('rejoin_room', (data, reply) => {
        if (typeof reply !== 'function' || !data || !data.roomId) return;
        let room = rooms[data.roomId];
        // if the server restarted, the host brings the room back
        if (!room && data.isHost) room = rooms[data.roomId] = { host: socket.id, password: data.password };
        if (!room || room.password !== data.password) return reply({ ok: false });
        if (data.isHost) {
            room.host = socket.id;
            clearTimeout(room.closing);
        }
        socket.join(data.roomId);
        reply({ ok: true, race: room.race || null });
    });

    socket.on('request_state', (data) => {
        const room = rooms[data.roomId];
        if (room) socket.to(room.host).emit('request_world_state');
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
        if (rooms[data.roomId] && data.mode === 'race') rooms[data.roomId].race = data;
        io.to(data.roomId).emit('start_game', data);
        console.log(`Room ${data.roomId} started mode: ${data.mode}`);
    });

    socket.on('race_won', (data) => {
        io.to(data.roomId).emit('race_won', data);
    });

    socket.on('return_to_lobby', (data) => {
        if (rooms[data.roomId]) delete rooms[data.roomId].race;
        io.to(data.roomId).emit('reset_lobby');
    });

    // --- 4. DISCONNECTION ---
    // 'disconnecting' still knows which rooms the player was in
    socket.on('disconnecting', () => {
        for (const roomId of socket.rooms) {
            if (roomId === socket.id) continue;
            socket.to(roomId).emit('player_left', socket.id);
            // give a dropped host two minutes to come back before closing the room
            const room = rooms[roomId];
            if (room && room.host === socket.id) room.closing = setTimeout(() => delete rooms[roomId], 120000);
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