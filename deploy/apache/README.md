# Deploiement derriere Apache HTTP Server (RHEL 9)

Navigateur -> HTTPS -> Apache httpd -> HTTP local -> Node.js / Express (127.0.0.1:3001)

## 1. Configuration de Node.js

Dans `backend/.env` :

```
PORT=3001
HOST=127.0.0.1        # seul Apache peut joindre Node
TRUST_PROXY=1         # Apache est le seul reverse proxy devant Express
COOKIE_SECURE=true    # le site est servi en HTTPS
SESSION_SECRET=<chaine aleatoire de 32+ caracteres>
```

`TRUST_PROXY=1` ne doit etre actif que si Node n'est joignable QUE par Apache
(`HOST=127.0.0.1`). Sinon un client pourrait falsifier son adresse IP et
contourner la limitation des tentatives de connexion.

## 2. Configuration d'Apache

```
sudo cp deploy/apache/cartographie-ssa.conf /etc/httpd/conf.d/
# adapter ServerName et les chemins des certificats
sudo apachectl configtest
sudo systemctl reload httpd
```

## 3. SELinux

Par defaut, SELinux interdit a Apache d'ouvrir des connexions vers un autre
service. Sans cette commande, Apache repond « 503 » :

```
sudo setsebool -P httpd_can_network_connect 1
```

## 4. Pare-feu

Ouvrir 80 et 443. Ne pas ouvrir 3001 : Node ecoute en local uniquement.

```
sudo firewall-cmd --permanent --add-service=http --add-service=https
sudo firewall-cmd --reload
```

## 5. Verification

- `curl -I http://<serveur>/` doit renvoyer une redirection 301 vers HTTPS.
- `curl -kI https://<serveur>/` doit renvoyer une redirection vers `/login.html`.
- `curl -I http://<serveur>:3001/` depuis une autre machine doit echouer.
- Le cookie `ssa_session` doit porter les attributs `Secure` et `HttpOnly`.
