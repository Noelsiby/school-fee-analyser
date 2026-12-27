const router = require('express').Router();

const ctrl = require('../controllers/appController');
const { authenticateParent } = require('../lib/parentAuth');

// Student App (parents). Uses its own login; staff logins don't work here and vice versa.
const prisma = require('../lib/prisma'); // shared, small pool

router.post('/activate', ctrl.activate);
router.post('/login',    ctrl.login);
router.get('/version',   require('../controllers/appAdminController').publicVersion); // public: download page + update check

router.use(authenticateParent(prisma));
router.get('/me', ctrl.me);
router.post  ('/push-token',          ctrl.savePushToken);
router.delete('/push-token',          ctrl.removePushToken);
router.get   ('/notifications',       ctrl.notifications);
router.post  ('/notifications/read',  ctrl.readNotifications);

const child = ['/children/:childId', ctrl.ownChild];
router.get(`${child[0]}/home`,       child[1], ctrl.home);
router.get(`${child[0]}/results`,    child[1], ctrl.results);
router.get(`${child[0]}/progress`,   child[1], ctrl.progress);
router.get(`${child[0]}/attendance`, child[1], ctrl.attendance);
router.get(`${child[0]}/timetable`,  child[1], ctrl.timetable);
router.get(`${child[0]}/notices`,    child[1], ctrl.notices);
router.get(`${child[0]}/profile`,    child[1], ctrl.profile);
router.get(`${child[0]}/photo`,      child[1], ctrl.photo);
const botCtrl = require('../controllers/botController');
router.get(`${child[0]}/bot`,         child[1], botCtrl.info);
router.post(`${child[0]}/bot/ask`,    child[1], botCtrl.ask);
router.post(`${child[0]}/bot/report`, child[1], botCtrl.report);

module.exports = router;
