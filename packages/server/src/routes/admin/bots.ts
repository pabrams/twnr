import { Router } from 'express';
import type { RouteDeps, Middleware } from '../middleware.js';
import { getBotStatuses } from '../../services/bot-supervisor.js';

export function createAdminBotRoutes(
    router: Router,
    _deps: RouteDeps,
    middleware: Middleware,
): void {
    const { authenticateAdmin } = middleware;

    router.get('/api/admin/bots', authenticateAdmin, (_req, res) => {
        res.json({ bots: getBotStatuses() });
    });
}
