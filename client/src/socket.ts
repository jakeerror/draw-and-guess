import { io, Socket } from 'socket.io-client';

// Подключаемся к своему origin: в dev Vite проксирует /socket.io на :3000
export const socket: Socket = io({ transports: ['websocket', 'polling'] });
