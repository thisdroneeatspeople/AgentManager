import { sessionManager } from './sessions.js';
import { authedFromRequest } from './auth.js';

export async function wsPlugin(fastify) {
  // @fastify/websocket v11 passes the raw ws as the first arg.
  fastify.get('/ws/sessions/:id', { websocket: true }, (socket, request) => {
    if (!authedFromRequest(fastify, request)) {
      socket.close(1008, 'unauthorized');
      return;
    }
    const session = sessionManager.get(request.params.id);
    if (!session) {
      socket.close(1011, 'no such session');
      return;
    }

    session.attach(socket);

    socket.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg.type === 'input') {
        session.write(msg.data);
      } else if (msg.type === 'resize') {
        session.setClientSize(socket, msg.cols, msg.rows);
      }
    });

    socket.on('close', () => session.detach(socket));
    socket.on('error', () => session.detach(socket));
  });
}
