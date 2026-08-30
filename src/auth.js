function requireLogin(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({ error: "Belum login" });
  }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session.userId) {
      return res.status(401).json({ error: "Belum login" });
    }
    if (!roles.includes(req.session.role)) {
      return res.status(403).json({ error: "Anda tidak punya akses untuk aksi ini" });
    }
    next();
  };
}

module.exports = { requireLogin, requireRole };
